/**
 * Suspending or demoting a host takes their live listings out of the catalogue and puts back
 * exactly those afterwards (closeout #17, gaps A1–A2). REAL Postgres
 * (`<DATABASE_URL db>_test_hostsusp`), fake payment provider. Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { PASSWORD } from "./bookings-fixtures";
import {
  HIDDEN,
  SHOWN,
  setupHostSuspension,
  TIMEOUT,
} from "./host-suspension.fixtures";

import type { HostSuspensionTest } from "./host-suspension.fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

let s: HostSuspensionTest;

beforeAll(async () => {
  s = await setupHostSuspension("hostsusp");
}, TIMEOUT);

afterAll(async () => {
  await s?.t.db.$client.end();
});

const statuses = async (ids: string[]) =>
  Promise.all(
    ids.map(async (id) => {
      const row = await s.listingOf(id);
      return [row?.status, row?.suspendedByAdmin, row?.pausedBySuspension];
    }),
  );

/** A payment started before the change and finished after it (current behaviour, pending A4). */
const expectHoldStillConfirms = async (providerRef: string, id: string) => {
  expect((await s.t.payAndWebhook(providerRef)).status).toBe(200);
  expect((await s.t.bookingOf(id))?.status).toBe("CONFIRMED");
};

describe("suspending a host (A1)", () => {
  it(
    "hides their live listings everywhere and refuses checkout; existing bookings are kept",
    async () => {
      const { t, admin } = s;
      const { host, live, guest } = await s.hostWithListings();
      const trip = await t.confirmedBooking(live.slotId, 1, guest.id);
      const hold = await t.checkout((await t.createUser()).id, live.slotId, 1);
      expect(await s.visibility(live, guest.id)).toEqual(SHOWN);

      await s.moderation.banUser({
        userId: host.id,
        input: { banReason: "spam" },
        actor: admin,
      });

      expect(await s.visibility(live, guest.id)).toEqual(HIDDEN);
      expect(await s.listingOf(live.experienceId)).toMatchObject({
        status: "PAUSED",
        pausedBySuspension: true,
      });
      await expect(
        s.tryCheckout((await t.createUser()).id, live.slotId),
      ).rejects.toMatchObject({ status: 404 });
      const [audit] = await s.auditOf("user.suspend", host.id);
      expect(audit?.metadata).toMatchObject({ listingsPaused: 1 });

      /* Existing bookings are left alone (A4 is the owner's call). */
      expect((await t.bookingOf(trip.bookingId))?.status).toBe("CONFIRMED");
      const read = await t.call(`/bookings/${trip.bookingId}`, guest);
      expect(read.status).toBe(200);
      await expectHoldStillConfirms(hold.providerRef, hold.bookingId);
    },
    TIMEOUT,
  );

  it(
    "unsuspending restores only the listings the suspension paused",
    async () => {
      const { host, live, ownPause, adminLock, rejected, guest } =
        await s.hostWithListings();
      const others = [
        ownPause.experienceId,
        adminLock.experienceId,
        rejected.experienceId,
      ];
      const before = await statuses(others);

      await s.moderation.banUser({
        userId: host.id,
        input: {},
        actor: s.admin,
      });
      expect(await statuses(others)).toEqual(before);
      await s.moderation.unbanUser({ userId: host.id, actor: s.admin });

      expect(await s.listingOf(live.experienceId)).toMatchObject({
        status: "APPROVED",
        pausedBySuspension: false,
      });
      expect(await statuses(others)).toEqual(before);
      expect(await s.visibility(live, guest.id)).toEqual(SHOWN);
      const [audit] = await s.auditOf("user.unsuspend", host.id);
      expect(audit?.metadata).toMatchObject({ listingsRestored: 1 });
    },
    TIMEOUT,
  );

  it(
    "brings the listings back when a timed ban lapses at the next sign-in",
    async () => {
      const { t } = s;
      const host = await t.signIn({ role: "HOST" });
      const live = await t.createListing({ hostId: host.id });
      await s.moderation.banUser({
        userId: host.id,
        input: { banExpiresIn: 3600 },
        actor: s.admin,
      });
      expect((await s.listingOf(live.experienceId))?.status).toBe("PAUSED");

      await t.db
        .update(t.schema.user)
        .set({ banExpires: new Date(Date.now() - 1000) })
        .where(t.orm.eq(t.schema.user.id, host.id));
      const [account] = await t.db
        .select({ email: t.schema.user.email })
        .from(t.schema.user)
        .where(t.orm.eq(t.schema.user.id, host.id));
      const { auth } = await import("@workspace/auth/server");
      const signedIn = await auth.api.signInEmail({
        body: { email: account?.email ?? "", password: PASSWORD },
        asResponse: true,
      });
      expect(signedIn.status).toBe(200);

      await vi.waitFor(
        async () => {
          const row = await s.listingOf(live.experienceId);
          expect(row?.status).toBe("APPROVED");
        },
        { timeout: 15_000, interval: 100 },
      );
    },
    TIMEOUT,
  );
});

describe("demoting a host (A2)", () => {
  it(
    "pauses their live listings (checkout refused), and re-promotion restores only those",
    async () => {
      const { t } = s;
      const { host, live, ownPause, guest } = await s.hostWithListings();
      const hold = await t.checkout((await t.createUser()).id, live.slotId, 1);

      await s.setRole(host.id, "GUEST");
      expect(await s.visibility(live, guest.id)).toEqual(HIDDEN);
      /* The host is not banned: only the pause stops this checkout. */
      await expect(
        s.tryCheckout((await t.createUser()).id, live.slotId),
      ).rejects.toMatchObject({ code: "bookings:error.slotUnavailable" });
      const [demoted] = await s.auditOf("user.role.change", host.id);
      expect(demoted?.metadata).toMatchObject({ listingsPaused: 1 });
      await expectHoldStillConfirms(hold.providerRef, hold.bookingId);

      await s.setRole(host.id, "HOST");
      expect(await s.visibility(live, guest.id)).toEqual(SHOWN);
      expect((await s.listingOf(ownPause.experienceId))?.status).toBe("PAUSED");
    },
    TIMEOUT,
  );

  it(
    "ban → demote → unban keeps the listings hidden until the host role is back",
    async () => {
      const { host, live } = await s.hostWithListings();
      await s.moderation.banUser({
        userId: host.id,
        input: {},
        actor: s.admin,
      });
      await s.setRole(host.id, "GUEST");
      await s.moderation.unbanUser({ userId: host.id, actor: s.admin });
      expect((await s.listingOf(live.experienceId))?.status).toBe("PAUSED");

      await s.setRole(host.id, "HOST");
      expect((await s.listingOf(live.experienceId))?.status).toBe("APPROVED");
    },
    TIMEOUT,
  );
});
