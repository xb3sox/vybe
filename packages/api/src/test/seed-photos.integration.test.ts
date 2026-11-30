/**
 * Demo photos for seeded listings on a REAL Postgres database
 * (`<DATABASE_URL db>_test_seedph`): drawn in code, stored through the real
 * upload path, attached like a host's own photos, served by the image route.
 */
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupHostTest } from "./host-fixtures";

import type { HostTest } from "./host-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
let t: HostTest;

beforeAll(async () => {
  t = await setupHostTest("seedph");
}, TIMEOUT);

afterAll(async () => {
  await t?.cleanup();
});

const imagesOf = async (experienceId: string) => {
  const [row] = await t.db
    .select({ images: t.schema.experience.images })
    .from(t.schema.experience)
    .where(t.orm.eq(t.schema.experience.id, experienceId));
  return row?.images ?? [];
};

describe("seeded listing photos", () => {
  it(
    "gives every listing without photos 2–3 real, attached, servable photos",
    async () => {
      const seed = await import("../modules/uploads/seed-photos");
      const first = await t.createListing();
      const second = await t.createListing({ hostId: first.hostId });
      const withPhoto = await t.createListing();
      await t.db
        .update(t.schema.experience)
        .set({ images: ["listings/keep-this-host-photo-000.webp"] })
        .where(t.orm.eq(t.schema.experience.id, withPhoto.experienceId));

      const result = await seed.seedListingPhotos();
      expect(result.listings).toBe(2);

      for (const listing of [first, second]) {
        const keys = await imagesOf(listing.experienceId);
        expect(keys.length).toBeGreaterThanOrEqual(2);
        expect(keys.length).toBeLessThanOrEqual(3);

        const rows = await t.db
          .select()
          .from(t.schema.upload)
          .where(t.orm.inArray(t.schema.upload.key, keys));
        expect(rows).toHaveLength(keys.length);
        for (const row of rows) {
          expect(row).toMatchObject({
            ownerId: listing.hostId,
            status: "ATTACHED",
            attachedToType: "experience",
            attachedToId: listing.experienceId,
            contentType: "image/webp",
          });
          expect(row.sizeBytes).toBeGreaterThan(0);
        }

        /* Served by the public image route, as WebP. */
        const response = await t.hostCall(`/uploads/${keys[0]}`, null);
        expect(response.status).toBe(200);
        const meta = await sharp(
          Buffer.from(await response.arrayBuffer()),
        ).metadata();
        expect(meta.format).toBe("webp");
        expect(meta.width).toBe(1200);
      }

      /* Listings that have photos are left alone; a second run is a no-op. */
      expect(await imagesOf(withPhoto.experienceId)).toEqual([
        "listings/keep-this-host-photo-000.webp",
      ]);
      expect(await seed.seedListingPhotos()).toEqual({
        listings: 0,
        photos: 0,
      });
    },
    TIMEOUT,
  );

  it("draws a different picture per listing and per photo", async () => {
    const { seedPhotoSvg } = await import("../modules/uploads/seed-photos");
    const a = seedPhotoSvg({ slug: "a", category: "SEA", variant: 0 });
    expect(seedPhotoSvg({ slug: "a", category: "SEA", variant: 0 })).toBe(a);
    expect(seedPhotoSvg({ slug: "a", category: "SEA", variant: 1 })).not.toBe(
      a,
    );
    expect(seedPhotoSvg({ slug: "b", category: "SEA", variant: 0 })).not.toBe(
      a,
    );
    /* Shapes only: no text, scripts or external references. */
    expect(a).not.toMatch(/<script|<text|href=/);
  });
});
