/**
 * Lock order of the host-listings rule under real concurrency (Codex review of #106, P1 1–2).
 * Each round starts both transactions at once. Without the fixes a round can deadlock
 * (Postgres aborts one: 40P01); with them every round must commit both. A deadlock here is
 * always a real bug, so this can only fail when the lock order is wrong. REAL Postgres
 * (`<DATABASE_URL db>_test_hostrace`). Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupHostSuspension, TIMEOUT } from "./host-suspension.fixtures";

import type { HostSuspensionTest } from "./host-suspension.fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const ROUNDS = 12;
let s: HostSuspensionTest;

beforeAll(async () => {
  s = await setupHostSuspension("hostrace");
}, TIMEOUT);

afterAll(async () => {
  await s?.t.db.$client.end();
});

/** Both settle; a deadlock or any other error fails the round. */
const both = async (a: Promise<unknown>, b: Promise<unknown>) => {
  const results = await Promise.allSettled([a, b]);
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
  }
};

describe("concurrent moderation never deadlocks", () => {
  it(
    "two hosts who reviewed each other's listings are suspended at the same time",
    async () => {
      const { t } = s;
      const review = async (authorId: string, slotId: string, id: string) => {
        const booking = await t.confirmedBooking(slotId, 1, authorId);
        await t.db.insert(t.schema.review).values({
          bookingId: booking.bookingId,
          experienceId: id,
          authorId,
          rating: 5,
          comment: "Great",
        });
      };

      for (let round = 0; round < ROUNDS; round += 1) {
        const a = await t.createUser("HOST");
        const b = await t.createUser("HOST");
        const listingA = await t.createListing({ hostId: a.id });
        const listingB = await t.createListing({ hostId: b.id });
        await review(a.id, listingB.slotId, listingB.experienceId);
        await review(b.id, listingA.slotId, listingA.experienceId);

        await both(
          s.moderation.banUser({ userId: a.id, input: {}, actor: s.admin }),
          s.moderation.banUser({ userId: b.id, input: {}, actor: s.admin }),
        );
        for (const id of [listingA.experienceId, listingB.experienceId]) {
          expect((await s.listingOf(id))?.status).toBe("PAUSED");
        }

        await both(
          s.moderation.unbanUser({ userId: a.id, actor: s.admin }),
          s.moderation.unbanUser({ userId: b.id, actor: s.admin }),
        );
        for (const id of [listingA.experienceId, listingB.experienceId]) {
          expect((await s.listingOf(id))?.status).toBe("APPROVED");
        }
      }
    },
    TIMEOUT,
  );

  it(
    "a host is demoted while an admin suspends one of their listings",
    async () => {
      const { t } = s;
      for (let round = 0; round < ROUNDS; round += 1) {
        const host = await t.createUser("HOST");
        const live = await t.createListing({ hostId: host.id });
        const version = (await s.listingOf(live.experienceId))?.version ?? 0;

        /* The listing decision may lose the version race (409): that is fine, a deadlock is not. */
        const decision = s.moderation
          .decideListing({
            id: live.experienceId,
            decision: "suspend",
            reason: "unsafe",
            version,
            actor: s.admin,
          })
          .catch((error: { code?: string }) => {
            if (error.code !== "moderation:error.conflict") throw error;
          });
        await both(s.setRole(host.id, "GUEST"), decision);

        expect((await s.listingOf(live.experienceId))?.status).toBe("PAUSED");
      }
    },
    TIMEOUT,
  );
});
