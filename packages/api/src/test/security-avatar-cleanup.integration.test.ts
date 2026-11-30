/**
 * Replaced profile photos on a REAL Postgres database (`<DATABASE_URL db>_test_avatars`):
 * the previous avatar object is queued in `upload_object_deletion` in the same
 * transaction as the change (trigger, migration 0031), and the uploads sweep
 * removes it from the bucket. Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupBookingsTest } from "./bookings-fixtures";

import type { BookingsTest } from "./bookings-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

/* The kit bucket: presigned DELETE URLs pointing at a stubbed fetch. */
vi.mock("@workspace/storage/server", () => ({
  getDeleteUrl: ({ path }: { path: string }) =>
    Promise.resolve({ url: `https://bucket.test/${path}?signed=1` }),
}));

const TIMEOUT = 180_000;
let t: BookingsTest;

beforeAll(async () => {
  t = await setupBookingsTest("avatars");
}, TIMEOUT);

afterAll(async () => {
  vi.unstubAllGlobals();
  await t?.db.$client.end();
});

const avatarKey = (userId: string, n: number) =>
  `avatars/${userId}/0f8c1c58-1f9c-4a52-9a43-5a3b2f6f6a1${n}.png`;
const publicUrl = (key: string) => `https://vybe.s3.example.com/${key}?v=1`;

const queued = async () =>
  (
    await t.db
      .select({ key: t.schema.uploadObjectDeletion.key })
      .from(t.schema.uploadObjectDeletion)
  ).map((row) => row.key);

const updateImage = async (user: { cookie: string }, image: string | null) => {
  const { auth } = await import("@workspace/auth/server");
  await auth.api.updateUser({
    headers: new Headers({ cookie: user.cookie }),
    body: { image },
  });
};

describe("replaced avatars", () => {
  it(
    "queues the previous avatar when the user replaces or removes it, and the sweep deletes it",
    async () => {
      const user = await t.signIn();
      const first = avatarKey(user.id, 1);
      const second = avatarKey(user.id, 2);

      await updateImage(user, publicUrl(first));
      expect(await queued()).not.toContain(first);

      /* Replaced through Better Auth (what the avatar form does). */
      await updateImage(user, publicUrl(second));
      expect(await queued()).toContain(first);
      expect(await queued()).not.toContain(second);

      /* Removed. */
      await updateImage(user, null);
      expect(await queued()).toContain(second);

      /* The sweep deletes both from the bucket and clears the outbox. */
      const deleted: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn((url: string | URL, init?: RequestInit) => {
          if (init?.method === "DELETE") deleted.push(String(url));
          return Promise.resolve(new Response(null, { status: 204 }));
        }),
      );
      const { retryObjectDeletions } =
        await import("../modules/uploads/service");
      await retryObjectDeletions(new Date(Date.now() + 5 * 60_000));
      vi.unstubAllGlobals();

      expect(deleted.some((url) => url.includes(first))).toBe(true);
      expect(deleted.some((url) => url.includes(second))).toBe(true);
      expect(await queued()).not.toContain(first);
      expect(await queued()).not.toContain(second);
    },
    TIMEOUT,
  );

  it(
    "leaves provider photos and other users' keys alone, and other profile edits change nothing",
    async () => {
      const user = await t.signIn();
      const stranger = await t.signIn();
      const before = await queued();

      await updateImage(user, "https://lh3.googleusercontent.com/a/photo=s96");
      await updateImage(user, publicUrl(avatarKey(stranger.id, 3)));
      await updateImage(user, publicUrl(avatarKey(user.id, 4)));
      expect(await queued()).toEqual(before);

      /* A name change does not touch the photo. */
      const { auth } = await import("@workspace/auth/server");
      await auth.api.updateUser({
        headers: new Headers({ cookie: user.cookie }),
        body: { name: "New name" },
      });
      expect(await queued()).toEqual(before);
    },
    TIMEOUT,
  );

  it(
    "leaves no old avatar behind when the account is deleted later",
    async () => {
      const user = await t.signIn();
      const old = avatarKey(user.id, 5);
      const current = avatarKey(user.id, 6);
      await updateImage(user, publicUrl(old));
      await updateImage(user, publicUrl(current));

      const deletion = await import("../modules/user/deletion");
      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.resolve(new Response(null, { status: 500 }))),
      );
      await deletion.deleteOwnAccount(user.id);
      vi.unstubAllGlobals();

      /* Bucket down: both stay queued for the sweep (the old one included). */
      expect(await queued()).toEqual(expect.arrayContaining([old, current]));
    },
    TIMEOUT,
  );

  it(
    "compares keys, not URLs: a new query string queues nothing, a key put back leaves the queue (review P1)",
    async () => {
      const user = await t.signIn();
      const first = avatarKey(user.id, 7);
      const second = avatarKey(user.id, 8);

      await updateImage(user, publicUrl(first));
      await updateImage(user, `https://vybe.s3.example.com/${first}?v=2`);
      expect(await queued()).not.toContain(first);

      await updateImage(user, publicUrl(second));
      expect(await queued()).toContain(first);
      /* Put back before the sweep ran: it must not be deleted any more. */
      await updateImage(user, publicUrl(first));
      expect(await queued()).not.toContain(first);
      expect(await queued()).toContain(second);
    },
    TIMEOUT,
  );

  it(
    "never deletes a queued key that is the current photo when the sweep runs (review P1)",
    async () => {
      const user = await t.signIn();
      const current = avatarKey(user.id, 9);
      await updateImage(user, publicUrl(current));
      /* However it got there (an old queue entry, a race), it is in the queue now. */
      await t.db
        .insert(t.schema.uploadObjectDeletion)
        .values({ key: current, updatedAt: new Date(Date.now() - 10 * 60_000) })
        .onConflictDoNothing();

      const deleted: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn((url: string | URL, init?: RequestInit) => {
          if (init?.method === "DELETE") deleted.push(String(url));
          return Promise.resolve(new Response(null, { status: 204 }));
        }),
      );
      const { retryObjectDeletions } =
        await import("../modules/uploads/service");
      await retryObjectDeletions(new Date(Date.now() + 5 * 60_000));
      vi.unstubAllGlobals();

      expect(deleted.some((url) => url.includes(current))).toBe(false);
      expect(await queued()).not.toContain(current);
    },
    TIMEOUT,
  );
});
