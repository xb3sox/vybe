/**
 * Payout approval — against a REAL Postgres database
 * (`<DATABASE_URL db>_test_mod_pay`, recreated empty on every run).
 *
 * The host-side "request payout" belongs to the Host slice, so requests are seeded here the way
 * it will create them: the amount moves from `available` to `reserved` and a PENDING row appears.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupModeration, TIMEOUT } from "./helpers/moderation";

import type { ModerationContext, SignedInUser } from "./helpers/moderation";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

let ctx: ModerationContext;
let admin: SignedInUser;
let admin2: SignedInUser;
let seq = 0;

const post = (user: SignedInUser, path: string, json: unknown = {}) =>
  ctx.call(path, user, { method: "POST", json });

/** A host with a balance and one PENDING payout whose amount is already reserved. */
const seedPayout = async ({
  amount = 40_000,
  available = 100_000,
  extraReserved = 0,
  unclaimed = false,
}: {
  amount?: number;
  available?: number;
  extraReserved?: number;
  unclaimed?: boolean;
} = {}) => {
  seq += 1;
  const host = await ctx.signIn(`host${seq}@pay.local`, "HOST");

  await ctx.db.insert(ctx.schema.hostBalance).values({
    hostId: host.id,
    availableHalalas: available,
    reservedHalalas: amount + extraReserved,
    paidOutHalalas: 5_000,
  });
  const [payout] = await ctx.db
    .insert(ctx.schema.payout)
    .values({
      hostId: host.id,
      amountHalalas: amount,
      destinationLabel: "SA•• •••• 1234",
      operationKey: `seed-${seq}`,
    })
    .returning();

  /* Most tests start after step 1: `admin` already claimed it before sending the transfer. */
  if (!unclaimed) {
    await ctx.db.insert(ctx.schema.payoutClaim).values({
      payoutId: payout!.id,
      claimedById: admin.id,
      claimedByName: "admin",
    });
  }

  return { host, payout: payout! };
};

const balance = async (hostId: string) => {
  const row = await ctx.db.query.hostBalance.findFirst({
    where: (b, { eq }) => eq(b.hostId, hostId),
  });
  return {
    available: row?.availableHalalas,
    reserved: row?.reservedHalalas,
    paidOut: row?.paidOutHalalas,
    version: row?.version,
  };
};

const payoutRow = (id: string) =>
  ctx.db.query.payout.findFirst({ where: (p, { eq }) => eq(p.id, id) });

const movements = (payoutId: string) =>
  ctx.db
    .select()
    .from(ctx.schema.moneyMovement)
    .where(ctx.eq(ctx.schema.moneyMovement.payoutId, payoutId));

const audit = (action: string, targetId: string) =>
  ctx.db
    .select()
    .from(ctx.schema.adminAuditLog)
    .where(
      ctx.and(
        ctx.eq(ctx.schema.adminAuditLog.action, action),
        ctx.eq(ctx.schema.adminAuditLog.targetId, targetId),
      ),
    );

beforeAll(async () => {
  ctx = await setupModeration("mod_pay");
  admin = await ctx.signIn("admin@pay.local", "ADMIN");
  admin2 = await ctx.signIn("admin2@pay.local", "ADMIN");
}, TIMEOUT);

afterAll(async () => {
  await ctx?.close();
});

describe("approve", () => {
  it(
    "marks it paid, moves reserved to paid-out, writes one ledger row, audits and notifies",
    async () => {
      const { host, payout } = await seedPayout({
        amount: 40_000,
        extraReserved: 20_000,
      });

      const response = await post(
        admin,
        `/moderation/payouts/${payout.id}/approve`,
        {
          reference: "TRX-2026-0001",
          note: "Paid from the main account",
        },
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        status: "PAID",
        replayed: false,
      });

      const row = await payoutRow(payout.id);
      expect(row?.status).toBe("PAID");
      expect(row?.providerRef).toBe("TRX-2026-0001");
      expect(row?.reviewedById).toBe(admin.id);
      expect(row?.reviewedAt).not.toBeNull();

      /* available stays; 40,000 left `reserved` (20,000 of other requests remain) and entered `paidOut`. */
      expect(await balance(host.id)).toMatchObject({
        available: 100_000,
        reserved: 20_000,
        paidOut: 45_000,
        version: 2,
      });

      const ledger = await movements(payout.id);
      expect(ledger).toHaveLength(1);
      expect(ledger[0]).toMatchObject({
        type: "PAYOUT",
        amountHalalas: 40_000,
        providerRef: "TRX-2026-0001",
        currency: "SAR",
        operationKey: `payout:${payout.id}`,
      });

      const [entry] = await audit("payout.approve", payout.id);
      expect(entry?.actorId).toBe(admin.id);
      expect(entry?.metadata).toMatchObject({
        hostId: host.id,
        amountHalalas: 40_000,
        reference: "TRX-2026-0001",
      });

      const [note] = await ctx.db
        .select()
        .from(ctx.schema.notification)
        .where(ctx.eq(ctx.schema.notification.userId, host.id));
      expect(note?.type).toBe("PAYOUT");
      expect(note?.data).toMatchObject({
        event: "payout.paid",
        amountHalalas: 40_000,
      });
    },
    TIMEOUT,
  );

  it(
    "is idempotent: approving again with the same reference changes nothing",
    async () => {
      const { host, payout } = await seedPayout();
      const url = `/moderation/payouts/${payout.id}/approve`;

      expect((await post(admin, url, { reference: "TRX-IDEM-1" })).status).toBe(
        200,
      );
      const after = await balance(host.id);

      const again = await post(admin, url, { reference: "TRX-IDEM-1" });
      expect(again.status).toBe(200);
      expect(await again.json()).toMatchObject({
        status: "PAID",
        replayed: true,
      });

      expect(await balance(host.id)).toEqual(after);
      expect(await movements(payout.id)).toHaveLength(1);
      expect(await audit("payout.approve", payout.id)).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    "refuses a different reference on an already paid payout (409)",
    async () => {
      const { payout } = await seedPayout();
      const url = `/moderation/payouts/${payout.id}/approve`;

      expect((await post(admin, url, { reference: "TRX-A-0001" })).status).toBe(
        200,
      );
      expect(
        (await post(admin2, url, { reference: "TRX-B-0002" })).status,
      ).toBe(409);

      expect((await payoutRow(payout.id))?.providerRef).toBe("TRX-A-0001");
      expect(await movements(payout.id)).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    "two admins approving at the same instant never pay twice",
    async () => {
      const { host, payout } = await seedPayout({ amount: 30_000 });
      const url = `/moderation/payouts/${payout.id}/approve`;

      const results = await Promise.all([
        post(admin, url, { reference: "TRX-RACE-1" }),
        post(admin2, url, { reference: "TRX-RACE-2" }),
      ]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        200, 409,
      ]);

      expect(await movements(payout.id)).toHaveLength(1);
      expect(await audit("payout.approve", payout.id)).toHaveLength(1);
      expect(await balance(host.id)).toMatchObject({
        available: 100_000,
        reserved: 0,
        paidOut: 35_000,
      });

      /* The claimer double-submitting the same reference: still one payment. */
      const second = await seedPayout({ amount: 30_000 });
      const both = await Promise.all([
        post(admin, `/moderation/payouts/${second.payout.id}/approve`, {
          reference: "TRX-SAME-1",
        }),
        post(admin, `/moderation/payouts/${second.payout.id}/approve`, {
          reference: "TRX-SAME-1",
        }),
      ]);
      expect(both.map((r) => r.status)).toEqual([200, 200]);
      expect(await movements(second.payout.id)).toHaveLength(1);
      expect(await audit("payout.approve", second.payout.id)).toHaveLength(1);
      expect((await balance(second.host.id)).paidOut).toBe(35_000);
    },
    TIMEOUT,
  );

  it(
    "needs a transfer reference",
    async () => {
      const { host, payout } = await seedPayout();
      const url = `/moderation/payouts/${payout.id}/approve`;
      const before = await balance(host.id);

      expect((await post(admin, url, {})).status).toBe(422);
      expect((await post(admin, url, { reference: "  " })).status).toBe(422);
      expect((await payoutRow(payout.id))?.status).toBe("PENDING");
      expect(await balance(host.id)).toEqual(before);
    },
    TIMEOUT,
  );

  it(
    "refuses when the reserved balance does not cover the payout, and changes nothing",
    async () => {
      const { host, payout } = await seedPayout({ amount: 40_000 });
      await ctx.db
        .update(ctx.schema.hostBalance)
        .set({ reservedHalalas: 10_000 })
        .where(ctx.eq(ctx.schema.hostBalance.hostId, host.id));

      const response = await post(
        admin,
        `/moderation/payouts/${payout.id}/approve`,
        {
          reference: "TRX-BAD-0001",
        },
      );

      expect(response.status).toBe(400);
      expect((await payoutRow(payout.id))?.status).toBe("PENDING");
      expect(await movements(payout.id)).toHaveLength(0);
      expect(await audit("payout.approve", payout.id)).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "unknown payout is 404",
    async () => {
      expect(
        (
          await post(admin, "/moderation/payouts/nope/approve", {
            reference: "TRX-0000",
          })
        ).status,
      ).toBe(404);
    },
    TIMEOUT,
  );
});

describe("claim before paying", () => {
  it(
    "only one admin can claim; the claim is audited and idempotent for its owner",
    async () => {
      const { payout } = await seedPayout({ unclaimed: true });
      const url = `/moderation/payouts/${payout.id}/claim`;

      const results = await Promise.all([post(admin, url), post(admin2, url)]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        200, 409,
      ]);

      const row = await ctx.db.query.payoutClaim.findFirst({
        where: (c, { eq }) => eq(c.payoutId, payout.id),
      });
      const winner = row?.claimedById === admin.id ? admin : admin2;
      const loser = winner === admin ? admin2 : admin;

      expect((await post(winner, url)).status).toBe(200);
      expect((await post(loser, url)).status).toBe(409);
      expect(await audit("payout.claim", payout.id)).toHaveLength(1);

      /* The listing shows who holds it. */
      const list = (await (
        await ctx.call("/moderation/payouts?status=PENDING", admin)
      ).json()) as { items: { id: string; claimedById: string | null }[] };
      expect(list.items.find((i) => i.id === payout.id)?.claimedById).toBe(
        winner.id,
      );
    },
    TIMEOUT,
  );

  it(
    "settling needs your own claim: unclaimed or claimed by someone else is refused",
    async () => {
      const unclaimed = await seedPayout({ unclaimed: true });
      const base = `/moderation/payouts/${unclaimed.payout.id}`;

      expect(
        (await post(admin, `${base}/approve`, { reference: "TRX-NOCLAIM" }))
          .status,
      ).toBe(409);

      await post(admin2, `${base}/claim`);
      expect(
        (await post(admin, `${base}/approve`, { reference: "TRX-NOCLAIM" }))
          .status,
      ).toBe(409);
      expect(
        (await post(admin, `${base}/reject`, { reason: "not mine" })).status,
      ).toBe(409);
      expect((await post(admin, `${base}/release`)).status).toBe(409);
      expect((await payoutRow(unclaimed.payout.id))?.status).toBe("PENDING");
      expect(await movements(unclaimed.payout.id)).toHaveLength(0);

      expect((await post(admin2, `${base}/release`)).status).toBe(200);
      expect(await audit("payout.release", unclaimed.payout.id)).toHaveLength(
        1,
      );
      /* After release anyone can claim again. */
      expect((await post(admin, `${base}/claim`)).status).toBe(200);
    },
    TIMEOUT,
  );

  it(
    "one bank transfer reference settles one payout only",
    async () => {
      const a = await seedPayout();
      const b = await seedPayout();

      expect(
        (
          await post(admin, `/moderation/payouts/${a.payout.id}/approve`, {
            reference: "TRX-DUP-0001",
          })
        ).status,
      ).toBe(200);
      const reused = await post(
        admin,
        `/moderation/payouts/${b.payout.id}/approve`,
        { reference: "TRX-DUP-0001" },
      );

      expect(reused.status).toBe(409);
      expect((await payoutRow(b.payout.id))?.status).toBe("PENDING");
      expect(await movements(b.payout.id)).toHaveLength(0);
      expect((await balance(b.host.id)).paidOut).toBe(5_000);
      expect(await audit("payout.approve", b.payout.id)).toHaveLength(0);
    },
    TIMEOUT,
  );
});

describe("reject", () => {
  it(
    "releases the reservation back to available, writes no ledger row, audits and notifies",
    async () => {
      const { host, payout } = await seedPayout({
        amount: 40_000,
        available: 60_000,
      });

      const response = await post(
        admin,
        `/moderation/payouts/${payout.id}/reject`,
        {
          reason: "IBAN does not match the account holder",
        },
      );
      expect(response.status).toBe(200);

      const row = await payoutRow(payout.id);
      expect(row?.status).toBe("REJECTED");
      expect(row?.note).toBe("IBAN does not match the account holder");
      expect(row?.reviewedById).toBe(admin.id);

      expect(await balance(host.id)).toMatchObject({
        available: 100_000,
        reserved: 0,
        paidOut: 5_000,
      });
      expect(await movements(payout.id)).toHaveLength(0);
      expect(await audit("payout.reject", payout.id)).toHaveLength(1);
      expect(
        (
          await ctx.db
            .select()
            .from(ctx.schema.notification)
            .where(ctx.eq(ctx.schema.notification.userId, host.id))
        ).some(
          (n) => (n.data as { event?: string }).event === "payout.rejected",
        ),
      ).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "needs a reason, and a decided payout cannot be decided again",
    async () => {
      const { host, payout } = await seedPayout();
      const reject = `/moderation/payouts/${payout.id}/reject`;

      expect((await post(admin, reject, {})).status).toBe(422);
      expect((await post(admin, reject, { reason: "bad iban" })).status).toBe(
        200,
      );
      const after = await balance(host.id);

      expect(
        (await post(admin2, reject, { reason: "second try" })).status,
      ).toBe(409);
      expect(
        (
          await post(admin2, `/moderation/payouts/${payout.id}/approve`, {
            reference: "TRX-LATE-1",
          })
        ).status,
      ).toBe(409);

      expect(await balance(host.id)).toEqual(after);
      expect(await movements(payout.id)).toHaveLength(0);
      expect(await audit("payout.reject", payout.id)).toHaveLength(1);
      expect(await audit("payout.approve", payout.id)).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "approve and reject at the same instant: exactly one decision, balances add up",
    async () => {
      const { host, payout } = await seedPayout({
        amount: 25_000,
        available: 75_000,
      });
      const total = 75_000 + 25_000 + 5_000;

      const results = await Promise.all([
        post(admin, `/moderation/payouts/${payout.id}/approve`, {
          reference: "TRX-MIX-001",
        }),
        post(admin2, `/moderation/payouts/${payout.id}/reject`, {
          reason: "changed my mind",
        }),
      ]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        200, 409,
      ]);

      const b = await balance(host.id);
      expect((b.available ?? 0) + (b.reserved ?? 0) + (b.paidOut ?? 0)).toBe(
        total,
      );
      expect(b.reserved).toBe(0);
      const decisions =
        (await audit("payout.approve", payout.id)).length +
        (await audit("payout.reject", payout.id)).length;
      expect(decisions).toBe(1);
    },
    TIMEOUT,
  );
});

describe("list", () => {
  it(
    "filters by status and shows the host balance next to each request",
    async () => {
      const { payout } = await seedPayout({
        amount: 12_345,
        available: 50_000,
      });

      const pending = (await (
        await ctx.call("/moderation/payouts?status=PENDING", admin)
      ).json()) as {
        items: {
          id: string;
          amountHalalas: number;
          availableHalalas: number;
          hostName: string;
        }[];
        byStatus: Record<string, number>;
      };
      const item = pending.items.find((i) => i.id === payout.id);
      expect(item).toMatchObject({
        amountHalalas: 12_345,
        availableHalalas: 50_000,
      });
      expect(pending.byStatus.PAID).toBeGreaterThan(0);

      const paid = (await (
        await ctx.call("/moderation/payouts?status=PAID", admin)
      ).json()) as { items: { status: string }[] };
      expect(paid.items.every((i) => i.status === "PAID")).toBe(true);
      expect(
        (await ctx.call("/moderation/payouts?status=BAD", admin)).status,
      ).toBe(422);
    },
    TIMEOUT,
  );
});
