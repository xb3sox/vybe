/**
 * Review fixes on a REAL Postgres database (`<DATABASE_URL db>_test_hosthard`):
 * upload limits on the bytes that arrive, the expiry race, upload slots and
 * retried deletions; listing versions, admin suspensions and pause vs
 * checkout; sessions in the listing's own zone; upcoming bookings in order.
 * Never weaken these.
 */
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { HOUR } from "./bookings-fixtures";
import { photoWithGps, setupHostTest } from "./host-fixtures";

import type { SignedInUser } from "./bookings-fixtures";
import type { HostTest } from "./host-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
const DAY_MS = 24 * HOUR;
let t: HostTest;

beforeAll(async () => {
  t = await setupHostTest("hosthard");
}, TIMEOUT);

afterAll(async () => {
  await t?.cleanup();
});

const json = async <T>(response: Response) => (await response.json()) as T;
const fileOf = (key: string) => path.join(t.uploadsDir, ...key.split("/"));
const uploadRow = async (key: string) => {
  const [row] = await t.db
    .select()
    .from(t.schema.upload)
    .where(t.orm.eq(t.schema.upload.key, key));
  return row;
};
const listingOf = async (host: SignedInUser, id: string) =>
  json<{ version: number; status: string }>(
    await t.hostCall(`/host/listings/${id}`, host),
  );

describe("uploads", () => {
  it("stops reading an oversized body that declares no length", async () => {
    const host = await t.signIn({ role: "HOST" });
    let sent = 0;
    const chunk = new Uint8Array(256 * 1024).fill(65);
    /* 12 MB of multipart, streamed, with no Content-Length header. */
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= 48) return controller.close();
        sent += 1;
        controller.enqueue(chunk);
      },
    });

    const response = await t.hostApp.request("/api/uploads", {
      method: "POST",
      headers: {
        cookie: host.cookie,
        "content-type": "multipart/form-data; boundary=vybe",
      },
      body,
      duplex: "half",
    } as RequestInit);
    expect(response.status).toBe(413);
    expect((await json<{ code: string }>(response)).code).toBe(
      "host:error.uploadTooLarge",
    );
    /* Cut off just past the 5 MB limit, not after all 12 MB. */
    expect(sent).toBeLessThan(30);
  });

  it("never expires a photo that a listing attached while the job waited", async () => {
    const host = await t.signIn({ role: "HOST" });
    const key = await t.uploadKey(host);
    const later = new Date(Date.now() + 25 * HOUR);

    let expiry: Promise<{ expired: number }> | undefined;
    await t.db.transaction(async (tx) => {
      /* A listing save: locks the row and attaches the photo… */
      await tx
        .update(t.schema.upload)
        .set({ status: "ATTACHED", attachedToType: "experience" })
        .where(t.orm.eq(t.schema.upload.key, key));
      /* …while the expiry job has already picked it and waits on that lock. */
      expiry = t.uploads.expirePendingUploads(later);
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    await expiry;

    expect((await uploadRow(key))?.status).toBe("ATTACHED");
    expect((await stat(fileOf(key))).isFile()).toBe(true);
    expect((await t.hostCall(`/uploads/${key}`, null)).status).toBe(200);
  });

  it("reserves upload slots atomically under parallel requests", async () => {
    const host = await t.signIn({ role: "HOST" });
    /* 22 of 24 slots are taken. */
    await t.db.insert(t.schema.upload).values(
      Array.from({ length: 22 }, (_, index) => ({
        ownerId: host.id,
        key: `listings/${"slotfill".padEnd(20, "x")}${String(index).padStart(4, "0")}.webp`,
        contentType: "image/webp",
        sizeBytes: 10,
      })),
    );
    const photo = await photoWithGps();

    const responses = await Promise.all(
      Array.from({ length: 6 }, () => t.uploadPhoto(host, photo)),
    );
    expect(responses.filter((r) => r.status === 201)).toHaveLength(2);
    expect(responses.filter((r) => r.status === 429)).toHaveLength(4);

    const pending = await t.db
      .select()
      .from(t.schema.upload)
      .where(
        t.orm.and(
          t.orm.eq(t.schema.upload.ownerId, host.id),
          t.orm.eq(t.schema.upload.status, "PENDING"),
        ),
      );
    expect(pending).toHaveLength(24);

    /* A refused photo gives its slot back. */
    const other = await t.signIn({ role: "HOST" });
    expect(
      (await t.uploadPhoto(other, Buffer.from("not an image at all"))).status,
    ).toBe(415);
    const left = await t.db
      .select()
      .from(t.schema.upload)
      .where(t.orm.eq(t.schema.upload.ownerId, other.id));
    expect(left).toEqual([]);
  });

  it("retries an object deletion that failed until storage confirms it", async () => {
    const host = await t.signIn({ role: "HOST" });
    const key = await t.uploadKey(host);
    const file = fileOf(key);
    /* Make the driver fail: the object path is now a non-empty folder. */
    await rm(file);
    await mkdir(file);
    await writeFile(path.join(file, "stuck"), "x");

    const deleted = await t.hostCall(`/uploads/${key}`, host, {
      method: "DELETE",
    });
    expect(deleted.status).toBe(200);
    expect((await uploadRow(key))?.status).toBe("DELETED");
    const queued = () =>
      t.db
        .select()
        .from(t.schema.uploadObjectDeletion)
        .where(t.orm.eq(t.schema.uploadObjectDeletion.key, key));
    expect(await queued()).toMatchObject([{ key, attempts: 1 }]);

    /* Still failing: it stays queued. */
    const soon = new Date(Date.now() + 2 * 60_000);
    expect((await t.uploads.retryObjectDeletions(soon)).removed).toBe(0);
    expect(await queued()).toMatchObject([{ attempts: 2 }]);

    /* Storage recovers: the sweep finishes the job. */
    await rm(file, { recursive: true });
    await writeFile(file, "bytes");
    const afterwards = new Date(Date.now() + 5 * 60_000);
    expect((await t.uploads.retryObjectDeletions(afterwards)).removed).toBe(1);
    expect(await queued()).toEqual([]);
    await expect(stat(file)).rejects.toThrow(/ENOENT/);
  });
});

describe("listings", () => {
  it("refuses a submit, pause or resume that carries another revision", async () => {
    const host = await t.signIn({ role: "HOST" });
    const draft = await t.draftListing(host);
    for (const version of [draft.version - 1, draft.version + 1]) {
      const response = await t.hostCall(
        `/host/listings/${draft.id}/submit`,
        host,
        { json: { version } },
      );
      expect(response.status).toBe(409);
      expect((await json<{ code: string }>(response)).code).toBe(
        "host:error.staleVersion",
      );
    }
    expect((await listingOf(host, draft.id)).status).toBe("DRAFT");

    const live = await t.createListing({ hostId: host.id });
    const { version } = await listingOf(host, live.experienceId);
    const stale = await t.hostCall(
      `/host/listings/${live.experienceId}/pause`,
      host,
      { json: { paused: true, version: version + 1 } },
    );
    expect(stale.status).toBe(409);
    expect((await listingOf(host, live.experienceId)).status).toBe("APPROVED");
  });

  it("keeps an admin-suspended listing out of the approval queue", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { experienceId } = await t.createListing({ hostId: host.id });
    await t.db
      .update(t.schema.experience)
      .set({ status: "PAUSED", suspendedByAdmin: true })
      .where(t.orm.eq(t.schema.experience.id, experienceId));
    const { version } = await listingOf(host, experienceId);

    const edit = await t.hostCall(`/host/listings/${experienceId}`, host, {
      method: "PATCH",
      json: { priceHalalas: 30_000, version },
    });
    expect(edit.status).toBe(403);
    expect((await json<{ code: string }>(edit)).code).toBe(
      "host:error.listingLocked",
    );
    const [row] = await t.db
      .select()
      .from(t.schema.experience)
      .where(t.orm.eq(t.schema.experience.id, experienceId));
    expect(row).toMatchObject({
      status: "PAUSED",
      suspendedByAdmin: true,
      priceHalalas: 10_000,
    });
  });

  it("blocks a pause while a guest is paying, on that listing only", async () => {
    const host = await t.signIn({ role: "HOST" });
    const target = await t.createListing({ hostId: host.id });
    const other = await t.createListing({ hostId: host.id });
    await t.confirmedBooking(other.slotId, 2);
    const pause = async (id: string) =>
      t.hostCall(`/host/listings/${id}/pause`, host, {
        json: { paused: true, version: (await listingOf(host, id)).version },
      });

    /* A hold (seats being paid for) on the target blocks it… */
    await t.checkout((await t.createUser()).id, target.slotId, 2);
    const blocked = await pause(target.experienceId);
    expect(blocked.status).toBe(409);
    expect((await json<{ code: string }>(blocked)).code).toBe(
      "host:error.listingHasBookings",
    );

    /* …a booking on another listing does not block a third one. */
    const free = await t.createListing({ hostId: host.id });
    expect((await pause(free.experienceId)).status).toBe(200);

    /* Pause and checkout racing on one listing: never both. */
    const raced = await t.createListing({ hostId: host.id });
    const guest = await t.createUser();
    const [paused, booked] = await Promise.all([
      pause(raced.experienceId),
      t.checkout(guest.id, raced.slotId, 1).then(
        () => true,
        () => false,
      ),
    ]);
    expect(paused.status === 200 && booked).toBe(false);
    expect(paused.status === 200 || booked).toBe(true);
  });
});

describe("calendar and bookings", () => {
  it("lists a session on its day in the listing's own time zone", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { experienceId } = await t.createListing({ hostId: host.id });
    await t.db
      .update(t.schema.experience)
      .set({ timezone: "Asia/Dubai" })
      .where(t.orm.eq(t.schema.experience.id, experienceId));
    const day = new Date(Date.now() + 5 * DAY_MS).toISOString().slice(0, 10);
    const before = new Date(new Date(`${day}T00:00:00Z`).getTime() - DAY_MS)
      .toISOString()
      .slice(0, 10);

    /* 00:30 in Dubai (UTC+4) is 23:30 the day before in Riyadh. */
    const created = await t.hostCall("/host/slots", host, {
      json: { experienceId, date: day, time: "00:30", capacity: 5 },
    });
    expect(created.status).toBe(201);
    const { created: slots } = await json<{ created: { startsAt: string }[] }>(
      created,
    );
    expect(slots[0]?.startsAt).toBe(`${before}T20:30:00.000Z`);

    const list = (from: string, to: string) =>
      t
        .hostCall(
          `/host/slots?from=${from}&to=${to}&experienceId=${experienceId}`,
          host,
        )
        .then((response) =>
          json<{ day: string; startsAt: string }[]>(response),
        );
    const onTheDay = (await list(day, day)).filter(
      (slot) => slot.startsAt === slots[0]?.startsAt,
    );
    expect(onTheDay).toMatchObject([{ day }]);
    /* And not on the day before, where a Riyadh-only window would put it. */
    expect(
      (await list(before, before)).some(
        (slot) => slot.startsAt === slots[0]?.startsAt,
      ),
    ).toBe(false);
  });

  it("shows upcoming bookings soonest first", async () => {
    const host = await t.signIn({ role: "HOST" });
    for (const hours of [72, 6, 30]) {
      const { slotId } = await t.createListing({
        hostId: host.id,
        startsInMs: hours * HOUR,
      });
      await t.confirmedBooking(slotId, 1);
    }

    const upcoming = await json<{ startsAt: string }[]>(
      await t.hostCall("/host/bookings?tab=upcoming", host),
    );
    const starts = upcoming.map((row) => new Date(row.startsAt).getTime());
    expect(starts).toHaveLength(3);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));

    /* The service sorts before it cuts: the nearest session survives a limit of 1. */
    const [next] = await t.service.listHostBookings({
      hostId: host.id,
      status: ["CONFIRMED"],
      from: new Date(),
      order: "asc",
      limit: 1,
    });
    expect(next?.startsAt.getTime()).toBe(starts[0]);
  });
});
