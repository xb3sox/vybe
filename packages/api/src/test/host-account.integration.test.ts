/**
 * The host account on a REAL Postgres database (`<DATABASE_URL db>_test_hostacct`):
 * becoming a host (audited), the payout IBAN (validated, encrypted, masked)
 * and what a host may see and do with bookings.
 * Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { HOUR } from "./bookings-fixtures";
import { setupHostTest, VALID_IBAN } from "./host-fixtures";

import type { SignedInUser } from "./bookings-fixtures";
import type { HostTest } from "./host-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
let t: HostTest;

beforeAll(async () => {
  t = await setupHostTest("hostacct");
}, TIMEOUT);

afterAll(async () => {
  await t?.cleanup();
});

const json = async <T>(response: Response) => (await response.json()) as T;

const saveIban = (host: SignedInUser, iban = VALID_IBAN) =>
  t.hostCall("/payouts/destination", host, {
    method: "PUT",
    json: { holderName: "Noura Al-Harbi", iban },
  });

describe("become a host", () => {
  const profile = {
    displayName: "نورة",
    bioAr: "أحب مشاركة مطبخ نجد.",
    bioEn: "",
    city: "Riyadh",
    phone: "055 123 4567",
  };

  it("promotes a verified guest once, with an audit row", async () => {
    const guest = await t.signIn();
    const response = await t.hostCall("/host/become", guest, { json: profile });
    expect(response.status).toBe(201);

    const [row] = await t.db
      .select()
      .from(t.schema.user)
      .where(t.orm.eq(t.schema.user.id, guest.id));
    expect(row?.role).toBe("HOST");
    const [saved] = await t.db
      .select()
      .from(t.schema.hostProfile)
      .where(t.orm.eq(t.schema.hostProfile.userId, guest.id));
    expect(saved?.phone).toBe("+966551234567");
    const audit = await t.db
      .select()
      .from(t.schema.adminAuditLog)
      .where(t.orm.eq(t.schema.adminAuditLog.targetId, guest.id));
    expect(audit.map((entry) => entry.action)).toEqual(["host.become"]);

    /* Now a host: the dashboard opens, a second request is refused. */
    expect((await t.hostCall("/host/overview", guest)).status).toBe(200);
    expect(
      (await t.hostCall("/host/become", guest, { json: profile })).status,
    ).toBe(409);
    const shown = await json<{ phoneLabel: string }>(
      await t.hostCall("/host/profile", guest),
    );
    expect(shown.phoneLabel).not.toContain("551234567");
  });

  it("refuses unverified accounts, bad phones and admin-demoted accounts", async () => {
    const unverified = await t.signInUnverified();
    expect(
      (await t.hostCall("/host/become", unverified, { json: profile })).status,
    ).toBe(403);

    const guest = await t.signIn();
    for (const phone of ["12345", "+971501234567", "0412345678"]) {
      expect(
        (
          await t.hostCall("/host/become", guest, {
            json: { ...profile, phone },
          })
        ).status,
      ).toBe(422);
    }

    await t.db
      .update(t.schema.user)
      .set({ hostRevokedByAdmin: true })
      .where(t.orm.eq(t.schema.user.id, guest.id));
    const revoked = await t.hostCall("/host/become", guest, { json: profile });
    expect(revoked.status).toBe(403);
    expect((await json<{ code: string }>(revoked)).code).toBe(
      "host:error.hostRevoked",
    );
  });
});

describe("payout destination", () => {
  it("validates Saudi IBANs and only ever returns a masked label", async () => {
    const host = await t.signIn({ role: "HOST" });
    for (const iban of [
      "SA0380000000608010167518" /* wrong check digits */,
      "AE070331234567890123456" /* not Saudi */,
      "SA03800000006080101675" /* too short */,
      "hello",
    ]) {
      expect((await saveIban(host, iban)).status).toBe(422);
    }

    const saved = await saveIban(host, "sa03 8000 0000 6080 1016 7519");
    expect(saved.status).toBe(200);
    const body = await saved.text();
    expect(body).toContain("7519");
    expect(body).not.toContain("80000000608010167519");

    const view = await (await t.hostCall("/payouts", host)).text();
    expect(view).not.toContain("608010167519");
    const [row] = await t.db
      .select()
      .from(t.schema.payoutDestination)
      .where(t.orm.eq(t.schema.payoutDestination.hostId, host.id));
    /* Encrypted at rest (key id stored with it), readable with the key. */
    expect(row?.ibanCiphertext).not.toContain("608010167519");
    expect(row?.ibanLast4).toBe("7519");
    const { decryptIban } = await import("../modules/payouts/crypto");
    expect(decryptIban(row?.ibanCiphertext ?? "")).toBe(VALID_IBAN);
    /* Guests and unverified hosts cannot set one. */
    expect((await saveIban(await t.signIn())).status).toBe(403);
    expect((await saveIban(await t.signInUnverified("HOST"))).status).toBe(403);
  });
});

describe("host bookings", () => {
  it("shows a first name and party size only, and cancels with a full refund", async () => {
    const host = await t.signIn({ role: "HOST" });
    const guest = await t.createUser();
    await t.db
      .update(t.schema.user)
      .set({ name: "Sara Al-Qahtani" })
      .where(t.orm.eq(t.schema.user.id, guest.id));
    const { slotId } = await t.createListing({
      hostId: host.id,
      startsInMs: 6 * HOUR,
    });
    const { bookingId } = await t.confirmedBooking(slotId, 3, guest.id);

    const list = await json<Record<string, unknown>[]>(
      await t.hostCall("/host/bookings?tab=upcoming", host),
    );
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ guestFirstName: "Sara", guests: 3 });
    const detail = await json<Record<string, unknown>>(
      await t.hostCall(`/host/bookings/${bookingId}`, host),
    );
    expect(detail).toMatchObject({
      guestFirstName: "Sara",
      canCancel: true,
      canComplete: false,
      earning: {
        baseHalalas: 30_000,
        feeHalalas: 3_600,
        amountHalalas: 26_400,
      },
    });
    for (const body of [JSON.stringify(list), JSON.stringify(detail)]) {
      expect(body).not.toContain("Al-Qahtani");
      expect(body).not.toContain("@test.local");
      expect(body).not.toContain(guest.id);
    }

    /* Not started: cannot be marked attended. A reason is required to cancel. */
    expect(
      (
        await t.hostCall(`/host/bookings/${bookingId}/complete`, host, {
          method: "POST",
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await t.hostCall(`/host/bookings/${bookingId}/cancel`, host, {
          json: { reason: "" },
        })
      ).status,
    ).toBe(422);

    /* Inside 24h a guest would get half; a host cancellation refunds everything. */
    const cancelled = await t.hostCall(
      `/host/bookings/${bookingId}/cancel`,
      host,
      { json: { reason: "Sandstorm warning" } },
    );
    expect(cancelled.status).toBe(200);
    expect(await json<Record<string, unknown>>(cancelled)).toMatchObject({
      status: "CANCELLED",
      refundedHalalas: 33_600,
    });
    expect((await t.bookingOf(bookingId))?.cancelReason).toBe(
      "Sandstorm warning",
    );
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(10);
  });

  it("lists a session in progress under upcoming, not under to confirm", async () => {
    const host = await t.signIn({ role: "HOST" });
    const running = await t.startedBooking(host.id);
    const ended = await t.startedBooking(host.id);
    /* `startedBooking` ends the session an hour ago: make one still running. */
    const stillOn = new Date(Date.now() + HOUR);
    await t.db
      .update(t.schema.availabilitySlot)
      .set({ endsAt: stillOn })
      .where(t.orm.eq(t.schema.availabilitySlot.id, running.slotId));
    await t.db
      .update(t.schema.booking)
      .set({ endsAt: stillOn })
      .where(t.orm.eq(t.schema.booking.id, running.bookingId));

    const ids = (rows: { id: string }[]) => rows.map((row) => row.id);
    const upcoming = await json<{ id: string; isInProgress: boolean }[]>(
      await t.hostCall("/host/bookings?tab=upcoming", host),
    );
    const toConfirm = await json<{ id: string; isInProgress: boolean }[]>(
      await t.hostCall("/host/bookings?tab=toComplete", host),
    );
    expect(ids(upcoming)).toEqual([running.bookingId]);
    expect(upcoming[0]?.isInProgress).toBe(true);
    expect(ids(toConfirm)).toEqual([ended.bookingId]);
    expect(toConfirm[0]?.isInProgress).toBe(false);

    /* Still running: the detail page does not offer "attended" yet. */
    const detail = await json<{ canComplete: boolean }>(
      await t.hostCall(`/host/bookings/${running.bookingId}`, host),
    );
    expect(detail.canComplete).toBe(false);
  });
});
