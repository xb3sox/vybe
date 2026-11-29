/**
 * Uploads on a REAL Postgres database (`<DATABASE_URL db>_test_hostup`): type by
 * content, the 5 MB cap, EXIF/GPS stripped, ownership, deletion and expiry.
 * Never weaken these.
 */
import { stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { photoWithGps, setupHostTest } from "./host-fixtures";

import type { HostTest } from "./host-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
let t: HostTest;

beforeAll(async () => {
  t = await setupHostTest("hostup");
}, TIMEOUT);

afterAll(async () => {
  await t?.cleanup();
});

const json = async <T>(response: Response) => (await response.json()) as T;

describe("uploads", () => {
  it("accepts real photos only, from verified hosts only", async () => {
    const host = await t.signIn({ role: "HOST" });
    expect((await t.uploadPhoto(null)).status).toBe(401);
    expect((await t.uploadPhoto(await t.signIn())).status).toBe(403);
    expect((await t.uploadPhoto(await t.signInUnverified("HOST"))).status).toBe(
      403,
    );

    for (const format of ["jpeg", "png", "webp"] as const) {
      expect(
        (await t.uploadPhoto(host, await photoWithGps(format))).status,
      ).toBe(201);
    }

    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    const gif = Buffer.from(
      "GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000;;;;;;",
    );
    const html = Buffer.from(
      "<!doctype html><script>alert(1)</script>".padEnd(64),
    );
    for (const bytes of [svg, gif, html]) {
      const response = await t.uploadPhoto(host, bytes);
      expect(response.status).toBe(415);
      expect((await json<{ code: string }>(response)).code).toBe(
        "host:error.uploadType",
      );
    }

    /* JPEG magic bytes in front of junk: sniffed as an image, refused by the decoder. */
    const fake = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.from("not really a jpeg at all".repeat(4)),
    ]);
    expect((await t.uploadPhoto(host, fake)).status).toBe(422);

    /* Empty and missing files. */
    expect((await t.uploadPhoto(host, Buffer.alloc(0))).status).toBe(400);
    expect(
      (await t.hostCall("/uploads", host, { body: new FormData() })).status,
    ).toBe(400);
  });

  it("enforces the 5 MB cap on the server", async () => {
    const host = await t.signIn({ role: "HOST" });
    const noise = Buffer.alloc(2200 * 2200 * 3);
    for (let index = 0; index < noise.length; index += 1) {
      noise[index] = (index * 2654435761) % 251;
    }
    const big = await sharp(noise, {
      raw: { width: 2200, height: 2200, channels: 3 },
    })
      .png({ compressionLevel: 0 })
      .toBuffer();
    expect(big.byteLength).toBeGreaterThan(5 * 1024 * 1024);

    const response = await t.uploadPhoto(host, big);
    expect(response.status).toBe(413);
    expect((await json<{ code: string }>(response)).code).toBe(
      "host:error.uploadTooLarge",
    );
  });

  it("strips EXIF and GPS, re-encodes to WebP and records the owner", async () => {
    const host = await t.signIn({ role: "HOST" });
    const original = await photoWithGps();
    expect((await sharp(original).metadata()).exif).toBeDefined();
    expect(original.includes("VybeCam")).toBe(true);

    const response = await t.uploadPhoto(host, original);
    expect(response.status).toBe(201);
    const created = await json<{ key: string; width: number }>(response);
    expect(created.key).toMatch(/^listings\/[A-Za-z0-9_-]{24}\.webp$/);

    const served = await t.hostCall(`/uploads/${created.key}`, null);
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/webp");
    expect(served.headers.get("x-content-type-options")).toBe("nosniff");
    const bytes = Buffer.from(await served.arrayBuffer());
    const metadata = await sharp(bytes).metadata();
    expect(metadata.format).toBe("webp");
    expect(metadata.exif).toBeUndefined();
    expect(metadata.xmp).toBeUndefined();
    expect(bytes.includes("VybeCam")).toBe(false);
    expect(bytes.includes("Exif")).toBe(false);

    const [row] = await t.db
      .select()
      .from(t.schema.upload)
      .where(t.orm.eq(t.schema.upload.key, created.key));
    expect(row).toMatchObject({
      ownerId: host.id,
      status: "PENDING",
      contentType: "image/webp",
      width: 640,
      height: 480,
    });

    /* A huge photo is scaled down to the web size. */
    const wide = await sharp({
      create: { width: 5000, height: 2500, channels: 3, background: "#a8401f" },
    })
      .jpeg()
      .toBuffer();
    const scaled = await json<{ width: number; height: number }>(
      await t.uploadPhoto(host, wide),
    );
    expect(scaled).toMatchObject({ width: 2000, height: 1000 });
  });

  it("lets only the owner use or delete a photo, and removes the file", async () => {
    const owner = await t.signIn({ role: "HOST" });
    const thief = await t.signIn({ role: "HOST" });
    const stolen = await t.uploadKey(owner);
    const mine = await t.uploadKey(thief);
    const draft = await t.draftListing(thief);

    /* Someone else's key cannot be put on a listing… */
    const attach = await t.hostCall(`/host/listings/${draft.id}`, thief, {
      method: "PATCH",
      json: { images: [mine, stolen], version: draft.version },
    });
    expect(attach.status).toBe(404);
    /* …nor deleted. */
    expect(
      (await t.hostCall(`/uploads/${stolen}`, thief, { method: "DELETE" }))
        .status,
    ).toBe(404);
    expect((await t.hostCall(`/uploads/${stolen}`, null)).status).toBe(200);

    /* A photo already on one listing cannot be reused on another. */
    const other = await t.draftListing(thief);
    const [used] = draft.fields.images;
    expect(
      (
        await t.hostCall(`/host/listings/${other.id}`, thief, {
          method: "PATCH",
          json: { images: [used], version: other.version },
        })
      ).status,
    ).toBe(404);

    /* Removing a photo from the listing deletes the row's object for good. */
    const file = path.join(t.uploadsDir, ...(used ?? "").split("/"));
    expect((await stat(file)).isFile()).toBe(true);
    const swapped = await t.hostCall(`/host/listings/${draft.id}`, thief, {
      method: "PATCH",
      json: { images: [mine], version: draft.version },
    });
    expect(swapped.status).toBe(200);
    expect((await t.hostCall(`/uploads/${used}`, null)).status).toBe(404);
    await expect(stat(file)).rejects.toThrow(/ENOENT/);
    const [row] = await t.db
      .select()
      .from(t.schema.upload)
      .where(t.orm.eq(t.schema.upload.key, mine));
    expect(row).toMatchObject({
      status: "ATTACHED",
      attachedToType: "experience",
      attachedToId: draft.id,
    });

    /* The owner deletes an unused photo; traversal-shaped keys are just 404. */
    expect(
      (await t.hostCall(`/uploads/${stolen}`, owner, { method: "DELETE" }))
        .status,
    ).toBe(200);
    expect((await t.hostCall(`/uploads/${stolen}`, null)).status).toBe(404);
    expect(
      (await t.hostCall("/uploads/listings/..%2F..%2Fpackage.json", null))
        .status,
    ).toBe(404);
  });

  it("caps photos per listing and expires uploads nobody attached", async () => {
    const host = await t.signIn({ role: "HOST" });
    const draft = await t.draftListing(host);
    const keys: string[] = [];
    for (let index = 0; index < 9; index += 1) {
      keys.push(await t.uploadKey(host));
    }
    const tooMany = await t.hostCall(`/host/listings/${draft.id}`, host, {
      method: "PATCH",
      json: { images: keys, version: draft.version },
    });
    expect(tooMany.status).toBe(422);

    const later = new Date(Date.now() + 25 * 60 * 60 * 1000);
    const { expired } = await t.uploads.expirePendingUploads(later);
    expect(expired).toBeGreaterThanOrEqual(9);
    expect((await t.hostCall(`/uploads/${keys[0]}`, null)).status).toBe(404);
    /* Attached photos stay. */
    expect(
      (await t.hostCall(`/uploads/${draft.fields.images[0]}`, null)).status,
    ).toBe(200);
  });
});
