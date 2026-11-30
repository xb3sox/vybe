/**
 * Admin Operations (refunds + charges needing review, job runs, email outbox)
 * against a REAL Postgres database (`<DATABASE_URL db>_test_mod_ops`).
 * Guards for every Operations route, audit rows, and the money rules:
 * a re-check never re-sends an ambiguous refund; "resolve" never moves money.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  makeBooking,
  makeExperience,
  setupModeration,
  TIMEOUT,
} from "./helpers/moderation";

import type { ModerationContext, SignedInUser } from "./helpers/moderation";
import type { PaymentProvider } from "@workspace/payments";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const HOUR = 3_600_000;

let ctx: ModerationContext;
let admin: SignedInUser;
let noMfaAdmin: SignedInUser;
let unverifiedAdmin: SignedInUser;
let guest: SignedInUser;
let host: SignedInUser;
let providerModule: typeof import("../modules/bookings/provider");
let real: PaymentProvider;

const MUTATIONS: [string, unknown][] = [
  ["/moderation/ops/refunds/x/recheck", undefined],
  ["/moderation/ops/refunds/x/resolve", { note: "refunded by phone" }],
  ["/moderation/ops/charges/x/recheck", undefined],
  ["/moderation/ops/charges/x/resolve", { note: "refunded by phone" }],
  ["/moderation/ops/emails/x/retry", undefined],
];

const READS = [
  "/moderation/ops/summary",
  "/moderation/ops/refunds",
  "/moderation/ops/charges",
  "/moderation/ops/jobs",
  "/moderation/ops/emails?status=FAILED",
];

const auditOf = (targetId: string) =>
  ctx.db
    .select()
    .from(ctx.schema.adminAuditLog)
    .where(ctx.eq(ctx.schema.adminAuditLog.targetId, targetId));

const auditCount = () => ctx.db.$count(ctx.schema.adminAuditLog);

const body = async <T>(response: Response) => (await response.json()) as T;

const post = (path: string, user: SignedInUser, json?: unknown) =>
  ctx.call(path, user, { method: "POST", json });

/** A booking with one paid provider charge (status as given). */
const makeCharge = async (status: "PAID" | "REVIEW") => {
  const experience = await makeExperience(ctx, host.id, {
    status: "APPROVED",
  });
  const row = await makeBooking(ctx, { guestId: guest.id, experience });
  const ref = Math.random().toString(36).slice(2, 10);
  const [pay] = await ctx.db
    .insert(ctx.schema.payment)
    .values({
      bookingId: row.id,
      userId: guest.id,
      amountHalalas: row.totalHalalas,
      provider: real.name,
      status: "PAID",
    })
    .returning();
  const [charge] = await ctx.db
    .insert(ctx.schema.bookingCharge)
    .values({
      bookingId: row.id,
      paymentId: pay?.id ?? "",
      userId: guest.id,
      kind: "INITIAL",
      status,
      amountHalalas: row.totalHalalas,
      provider: real.name,
      providerRef: `inv_${ref}`,
      providerChargeRef: `ch_${ref}`,
      guests: row.guests,
      holdExpiresAt: new Date(Date.now() - 2 * HOUR),
      settledAt: new Date(Date.now() - 30 * HOUR),
    })
    .returning();
  if (!charge || !pay) throw new Error("charge not created");
  return { booking: row, payment: pay, charge };
};

/** A refund attempt that was SENT a day ago and never seen at the provider. */
const makeReviewRefund = async () => {
  const { booking, payment, charge } = await makeCharge("PAID");
  const [refund] = await ctx.db
    .insert(ctx.schema.bookingRefund)
    .values({
      bookingId: booking.id,
      paymentId: payment.id,
      chargeId: charge.id,
      kind: "CANCEL",
      status: "REVIEW",
      provider: charge.provider,
      providerChargeRef: charge.providerChargeRef ?? "",
      amountHalalas: 10_000,
      baseRefundedHalalas: 0,
      postedAt: new Date(Date.now() - 26 * HOUR),
      createdAt: new Date(Date.now() - 26 * HOUR),
    })
    .returning();
  if (!refund) throw new Error("refund not created");
  return { booking, charge, refund };
};

/** Swaps the provider's read calls (and watches `refund`) for one test. */
const stubProvider = (patch: Partial<PaymentProvider>) => {
  const refund = vi.fn<PaymentProvider["refund"]>(() =>
    Promise.reject(new Error("must not be called")),
  );
  providerModule.setPaymentProviderForTests({ ...real, refund, ...patch });
  return { refund };
};

const refusal = async (path: string, json?: unknown) => {
  const init = { method: "POST", json };
  return [
    (await ctx.call(path, guest, init)).status,
    (await ctx.call(path, host, init)).status,
    (await ctx.call(path, null, init)).status,
    (await ctx.call(path, noMfaAdmin, init)).status,
    (await ctx.call(path, unverifiedAdmin, init)).status,
  ];
};

beforeAll(async () => {
  ctx = await setupModeration("mod_ops");
  providerModule = await import("../modules/bookings/provider");
  real = providerModule.getPaymentProvider();
  admin = await ctx.signIn("admin@ops.local", "ADMIN");
  guest = await ctx.signIn("sara.guest@ops.local", "GUEST");
  host = await ctx.signIn("host@ops.local", "HOST");
  /* Enrolled, but this session never passed the second factor. */
  noMfaAdmin = await ctx.signIn("nomfa-admin@ops.local", "ADMIN");
  await ctx.db
    .delete(ctx.schema.sessionMfa)
    .where(ctx.eq(ctx.schema.sessionMfa.userId, noMfaAdmin.id));
  unverifiedAdmin = await ctx.signIn("unverified-admin@ops.local", "ADMIN");
  await ctx.db
    .update(ctx.schema.user)
    .set({ emailVerified: false })
    .where(ctx.eq(ctx.schema.user.id, unverifiedAdmin.id));
}, TIMEOUT);

afterAll(async () => {
  providerModule?.setPaymentProviderForTests(null);
  await ctx?.close();
});

describe("operations guards", () => {
  it.each(MUTATIONS)(
    "POST %s: guest/host 403, anonymous 401, admin without MFA 401, unverified admin 403",
    async (path, json) => {
      const before = await auditCount();
      expect(await refusal(path, json)).toEqual([403, 403, 401, 401, 403]);
      expect(await auditCount()).toBe(before);
    },
    TIMEOUT,
  );

  it.each(READS)(
    "GET %s is for admins with a two-factor session",
    async (path) => {
      expect((await ctx.call(path, guest)).status).toBe(403);
      expect((await ctx.call(path, host)).status).toBe(403);
      expect((await ctx.call(path, null)).status).toBe(401);
      expect((await ctx.call(path, noMfaAdmin)).status).toBe(401);
      expect((await ctx.call(path, admin)).status).toBe(200);
    },
    TIMEOUT,
  );
});

describe("refunds needing review", () => {
  it(
    "re-check only re-reads an ambiguous refund (never re-sends it) and is audited",
    async () => {
      const { refund } = await makeReviewRefund();
      const list = await body<{ items: { id: string; bookingCode: string }[] }>(
        await ctx.call("/moderation/ops/refunds", admin),
      );
      expect(list.items.map((item) => item.id)).toContain(refund.id);

      /* The provider still shows nothing refunded. */
      const spy = stubProvider({
        fetchCharge: (chargeRef) =>
          Promise.resolve({
            chargeRef,
            amountHalalas: 22_400,
            currency: "SAR",
            refundedHalalas: 0,
          }),
      });
      const response = await post(
        `/moderation/ops/refunds/${refund.id}/recheck`,
        admin,
      );
      expect(response.status).toBe(200);
      expect(await body(response)).toMatchObject({
        status: "REVIEW",
        confirmedHalalas: 0,
      });
      expect(spy.refund).not.toHaveBeenCalled();
      const audit = await auditOf(refund.id);
      expect(audit.map((row) => row.action)).toEqual(["ops.refund.recheck"]);
      expect(audit[0]).toMatchObject({ actorId: admin.id });
    },
    TIMEOUT,
  );

  it(
    "re-check ledgers a refund that landed late at the provider",
    async () => {
      const { refund, booking } = await makeReviewRefund();
      const spy = stubProvider({
        fetchCharge: (chargeRef) =>
          Promise.resolve({
            chargeRef,
            amountHalalas: 22_400,
            currency: "SAR",
            refundedHalalas: 10_000,
          }),
      });
      const response = await post(
        `/moderation/ops/refunds/${refund.id}/recheck`,
        admin,
      );
      expect(await body(response)).toMatchObject({
        status: "SUCCEEDED",
        confirmedHalalas: 10_000,
      });
      expect(spy.refund).not.toHaveBeenCalled();
      const movements = await ctx.db
        .select()
        .from(ctx.schema.moneyMovement)
        .where(ctx.eq(ctx.schema.moneyMovement.bookingId, booking.id));
      expect(movements.map((row) => [row.type, row.amountHalalas])).toEqual([
        ["REFUND", 10_000],
      ]);
      /* Settled: it leaves the queue, and a second re-check is refused. */
      expect(
        (await post(`/moderation/ops/refunds/${refund.id}/recheck`, admin))
          .status,
      ).toBe(409);
    },
    TIMEOUT,
  );

  it(
    "resolve needs a note, leaves money untouched, is audited once",
    async () => {
      const { refund, booking } = await makeReviewRefund();
      const path = `/moderation/ops/refunds/${refund.id}/resolve`;
      expect((await post(path, admin, { note: "" })).status).toBe(422);

      const response = await post(path, admin, {
        note: "Refunded in the provider dashboard",
      });
      expect(response.status).toBe(200);
      expect((await post(path, admin, { note: "again please" })).status).toBe(
        409,
      );

      const [row] = await ctx.db
        .select()
        .from(ctx.schema.bookingRefund)
        .where(ctx.eq(ctx.schema.bookingRefund.id, refund.id));
      expect(row?.status).toBe("REVIEW");
      expect(
        await ctx.db.$count(
          ctx.schema.moneyMovement,
          ctx.eq(ctx.schema.moneyMovement.bookingId, booking.id),
        ),
      ).toBe(0);
      const audit = await auditOf(refund.id);
      expect(audit.map((entry) => entry.action)).toEqual([
        "ops.refund.resolve",
      ]);
      expect(audit[0]?.metadata).toMatchObject({
        note: "Refunded in the provider dashboard",
      });
      const list = await body<{ items: { id: string }[] }>(
        await ctx.call("/moderation/ops/refunds", admin),
      );
      expect(list.items.map((item) => item.id)).not.toContain(refund.id);
    },
    TIMEOUT,
  );
});

describe("charges in review", () => {
  it(
    "lists, re-checks (read-only) and resolves a REVIEW charge",
    async () => {
      const { charge } = await makeCharge("REVIEW");
      const list = await body<{
        items: { id: string; providerRef: string; amountHalalas: number }[];
      }>(await ctx.call("/moderation/ops/charges", admin));
      expect(list.items.find((item) => item.id === charge.id)).toMatchObject({
        providerRef: charge.providerRef,
        amountHalalas: 22_400,
      });

      stubProvider({
        fetchPayment: (providerRef) =>
          Promise.resolve({
            providerRef,
            status: "PAID",
            amountHalalas: 22_400,
            currency: "SAR",
            capturedHalalas: 20_000,
            chargeCurrency: "SAR",
            refundedHalalas: 0,
            chargeRef: charge.providerChargeRef,
            method: "mada",
            metadata: {},
          }),
      });
      const checked = await post(
        `/moderation/ops/charges/${charge.id}/recheck`,
        admin,
      );
      expect(checked.status).toBe(200);
      expect(await body(checked)).toMatchObject({
        providerStatus: "PAID",
        capturedHalalas: 20_000,
        matches: false,
      });

      const resolved = await post(
        `/moderation/ops/charges/${charge.id}/resolve`,
        admin,
        { note: "Guest refunded the difference" },
      );
      expect(resolved.status).toBe(200);
      const [row] = await ctx.db
        .select()
        .from(ctx.schema.bookingCharge)
        .where(ctx.eq(ctx.schema.bookingCharge.id, charge.id));
      expect(row?.status).toBe("REVIEW");
      expect((await auditOf(charge.id)).map((entry) => entry.action)).toEqual(
        expect.arrayContaining(["ops.charge.recheck", "ops.charge.resolve"]),
      );
    },
    TIMEOUT,
  );

  it(
    "refuses a charge that is not in REVIEW",
    async () => {
      const { charge } = await makeCharge("PAID");
      expect(
        (
          await post(`/moderation/ops/charges/${charge.id}/resolve`, admin, {
            note: "nothing to do",
          })
        ).status,
      ).toBe(409);
      expect(await auditOf(charge.id)).toHaveLength(0);
    },
    TIMEOUT,
  );
});
