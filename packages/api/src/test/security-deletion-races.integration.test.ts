/**
 * Security pass (review fixes) — account deletion vs. money and bookings:
 * checkout cannot commit against a deleted guest or host (also under a real
 * race), deletion waits for uncredited earnings, the profile photo is queued
 * for removal, and the export covers hosted bookings and community writing.
 * Real Postgres, real services.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { HOUR, setupBookingsTest } from "./bookings-fixtures";

import type { BookingsTest } from "./bookings-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;

let t: BookingsTest;
let deletion: typeof import("../modules/user/deletion");
let exporter: typeof import("../modules/user/export");

const rejectsWith = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return (error as { code?: string }).code ?? "error";
  }
  return null;
};

beforeAll(async () => {
  t = await setupBookingsTest("secraces");
  deletion = await import("../modules/user/deletion");
  exporter = await import("../modules/user/export");
}, TIMEOUT);

afterAll(async () => {
  await t?.db.$client.end();
});

describe("checkout vs. account deletion (review P1)", () => {
  it(
    "refuses a checkout for a deleted guest or on a deleted host's listing",
    async () => {
      const { slotId, hostId } = await t.createListing();
      const guest = await t.createUser();

      await t.db
        .update(t.schema.user)
        .set({ deletedAt: new Date() })
        .where(t.orm.eq(t.schema.user.id, hostId));
      expect(await rejectsWith(() => t.checkout(guest.id, slotId, 1))).toBe(
        "bookings:error.notFound",
      );

      const other = await t.createListing();
      const gone = await t.createUser();
      await t.db
        .update(t.schema.user)
        .set({ deletedAt: new Date() })
        .where(t.orm.eq(t.schema.user.id, gone.id));
      expect(
        await rejectsWith(() => t.checkout(gone.id, other.slotId, 1)),
      ).toBe("bookings:error.notFound");
    },
    TIMEOUT,
  );

  it(
    "never leaves a live booking on a tombstoned host when both race",
    async () => {
      for (let round = 0; round < 5; round += 1) {
        const { slotId, hostId } = await t.createListing();
        const guest = await t.createUser();

        const [checkout, removal] = await Promise.allSettled([
          t.checkout(guest.id, slotId, 1),
          deletion.deleteOwnAccount(hostId),
        ]);

        /* Exactly one wins: the booking blocks the deletion, or the tombstone blocks the booking. */
        expect(
          [checkout, removal].filter((r) => r.status === "fulfilled"),
        ).toHaveLength(1);

        const [host] = await t.db
          .select({ deletedAt: t.schema.user.deletedAt })
          .from(t.schema.user)
          .where(t.orm.eq(t.schema.user.id, hostId));
        const live = await t.db
          .select({ id: t.schema.booking.id })
          .from(t.schema.booking)
          .where(t.orm.eq(t.schema.booking.hostId, hostId));
        expect(host?.deletedAt && live.length > 0).toBeFalsy();
      }
    },
    TIMEOUT,
  );
});

describe("deletion waits for host earnings (review P1)", () => {
  it(
    "blocks while an ended booking is not completed or a completed one is not credited",
    async () => {
      const { slotId, hostId } = await t.createListing();
      const { bookingId } = await t.confirmedBooking(slotId, 1);

      /* The session is over but the completion job has not run. */
      await t.db
        .update(t.schema.booking)
        .set({
          startsAt: new Date(Date.now() - 5 * HOUR),
          endsAt: new Date(Date.now() - 3 * HOUR),
        })
        .where(t.orm.eq(t.schema.booking.id, bookingId));
      expect(await deletion.getDeletionBlockers(hostId)).toContain(
        "earningsPending",
      );

      /* Completed, but the earning is not credited yet. */
      await t.db
        .update(t.schema.booking)
        .set({ status: "COMPLETED", completedAt: new Date() })
        .where(t.orm.eq(t.schema.booking.id, bookingId));
      expect(await deletion.getDeletionBlockers(hostId)).toContain(
        "earningsPending",
      );
      expect(await rejectsWith(() => deletion.deleteOwnAccount(hostId))).toBe(
        "auth:account.delete.blocked.earningsPending",
      );
    },
    TIMEOUT,
  );
});

describe("profile photo and export (review P2)", () => {
  it(
    "queues the current avatar object for removal",
    async () => {
      const member = await t.createUser();
      const key = `avatars/${member.id}/0f8c1c58-1f9c-4a52-9a43-5a3b2f6f6a10.png`;
      await t.db
        .update(t.schema.user)
        .set({ image: `https://vybe.s3.example.com/${key}?v=1` })
        .where(t.orm.eq(t.schema.user.id, member.id));

      await deletion.deleteOwnAccount(member.id);

      /* No bucket in tests: the delete fails and the key stays queued for the sweep. */
      const queued = await t.db
        .select()
        .from(t.schema.uploadObjectDeletion)
        .where(t.orm.eq(t.schema.uploadObjectDeletion.key, key));
      expect(queued).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    "includes hosted bookings (no guest details) and the caller's posts and comments",
    async () => {
      const { slotId, hostId, experienceId } = await t.createListing();
      const { guestId } = await t.confirmedBooking(slotId, 2);
      const [community] = await t.db
        .insert(t.schema.community)
        .values({
          slug: `c-${Date.now()}`,
          nameAr: "مجتمع",
          nameEn: "Community",
          descriptionAr: "وصف",
          descriptionEn: "Description",
        })
        .returning();
      const [post] = await t.db
        .insert(t.schema.communityPost)
        .values({
          communityId: community?.id ?? "",
          authorId: hostId,
          body: "host post",
          experienceId,
        })
        .returning();
      await t.db.insert(t.schema.postComment).values([
        { postId: post?.id ?? "", authorId: hostId, body: "host comment" },
        { postId: post?.id ?? "", authorId: guestId, body: "guest comment" },
      ]);

      const data = await exporter.exportUserData(hostId);
      expect(data.hostedBookings).toHaveLength(1);
      expect(data.hostedBookings[0]?.guests).toBe(2);
      expect(data.communityPosts.map((p) => p.body)).toEqual(["host post"]);
      expect(data.communityComments.map((c) => c.body)).toEqual([
        "host comment",
      ]);

      const text = JSON.stringify(data);
      expect(text).not.toContain(guestId);
      expect(text).not.toContain(`${guestId}@test.local`);
      expect(text).not.toContain("guest comment");
    },
    TIMEOUT,
  );
});
