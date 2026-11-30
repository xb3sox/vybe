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
    "a host is demoted while a reviewer of two of their listings is suspended (ascending ids)",
    async () => {
      const { t } = s;
      /* The higher id is stored FIRST, so heap (bulk UPDATE) order is the reverse of id order. */
      const listingWithId = async (hostId: string, id: string) => {
        const startsAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
        await t.db.insert(t.schema.experience).values({
          id,
          hostId,
          slug: id,
          titleAr: "عشاء في الصحراء",
          titleEn: "Desert dinner",
          descriptionAr: "وصف",
          descriptionEn: "Description",
          category: "DESERT",
          city: "Riyadh",
          priceHalalas: 10_000,
          durationMinutes: 120,
          maxGuests: 10,
          status: "APPROVED",
        });
        await t.db.insert(t.schema.availabilitySlot).values({
          id: `slot_${id}`,
          experienceId: id,
          startsAt,
          endsAt: new Date(startsAt.getTime() + 2 * 60 * 60 * 1000),
          capacity: 10,
          seatsLeft: 10,
        });
        return `slot_${id}`;
      };
      const lockWaiter = async () => {
        for (let i = 0; i < 200; i += 1) {
          const [row] = await t.db.execute<{ n: number }>(
            t.orm.sql`select count(*)::int as n from pg_stat_activity
              where datname = current_database() and wait_event_type = 'Lock'`,
          );
          if ((row?.n ?? 0) > 0) return;
          await new Promise((resolve) => {
            setTimeout(resolve, 25);
          });
        }
        throw new Error("the demotion never waited on a listing");
      };

      for (let round = 0; round < 3; round += 1) {
        const host = await t.createUser("HOST");
        const reviewer = await t.createUser();
        const stamp = `${Date.now().toString(36)}_${round}`;
        const high = `exp_race_${stamp}_b`;
        const low = `exp_race_${stamp}_a`;
        for (const id of [high, low]) {
          const slotId = await listingWithId(host.id, id);
          const booking = await t.confirmedBooking(slotId, 1, reviewer.id);
          await t.db.insert(t.schema.review).values({
            bookingId: booking.bookingId,
            experienceId: id,
            authorId: reviewer.id,
            rating: 5,
            comment: "Great",
          });
        }

        /* A reviewer suspension's listing locks, ascending id: the low one, then (once the
           demotion waits) the high one. Deterministic: the order is forced, not timed. */
        let holding!: () => void;
        const held = new Promise<void>((resolve) => {
          holding = resolve;
        });
        const suspension = t.db.transaction(async (tx) => {
          await tx.execute(
            t.orm.sql`select id from experience where id = ${low} for update`,
          );
          holding();
          await lockWaiter();
          await tx.execute(
            t.orm.sql`select id from experience where id = ${high} for update`,
          );
        });
        await held;
        await both(suspension, s.setRole(host.id, "GUEST"));

        for (const id of [low, high]) {
          expect((await s.listingOf(id))?.status).toBe("PAUSED");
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
