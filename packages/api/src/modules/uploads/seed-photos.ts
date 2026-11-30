/**
 * Demo photos for the seeded listings (development and CI only).
 *
 * Every picture is drawn here, from code: a sky gradient, a sun and layered
 * hills in the listing category's colours, varied by the listing slug. No
 * downloads, no third-party images, nothing committed. Each picture then goes
 * through the REAL upload path (`createUpload`: sniff, re-encode to WebP,
 * owner row, object store) and is attached like a host's own photo
 * (`syncAttachedUploads`), so cards, the gallery and OG images serve it.
 */
import { createHash } from "node:crypto";
import sharp from "sharp";

import { eq, sql } from "@workspace/db";
import { experience } from "@workspace/db/schema";
import { db } from "@workspace/db/server";

import { createUpload, deleteOwnUpload, syncAttachedUploads } from "./service";

/** Same target as a host's listing photos (`host/listings.ts`). */
const LISTING_UPLOAD_TARGET = "experience";
const WIDTH = 1200;
const HEIGHT = 800;

interface Palette {
  skyTop: string;
  skyBottom: string;
  sun: string;
  layers: [string, string, string];
}

const DESERT: Palette = {
  skyTop: "#f6c28b",
  skyBottom: "#fbe3c4",
  sun: "#fff4dc",
  layers: ["#e0a15e", "#c97a3d", "#9c5427"],
};

const PALETTES: Partial<Record<string, Palette>> = {
  DESERT,
  HERITAGE: {
    skyTop: "#d9b48f",
    skyBottom: "#f3e2cc",
    sun: "#fff1de",
    layers: ["#c09468", "#9a6f48", "#6f4b2e"],
  },
  FOOD: {
    skyTop: "#e8a87c",
    skyBottom: "#f7dcc2",
    sun: "#fff0e0",
    layers: ["#c8794f", "#a2553a", "#733826"],
  },
  ADVENTURE: {
    skyTop: "#8fb3d9",
    skyBottom: "#dbe8f3",
    sun: "#fff7e6",
    layers: ["#b48a64", "#8a6446", "#5c412e"],
  },
  NATURE: {
    skyTop: "#9cc5b0",
    skyBottom: "#e2efe6",
    sun: "#fffbe8",
    layers: ["#7fa37f", "#5b7f5e", "#3c5a41"],
  },
  SEA: {
    skyTop: "#7fb8d6",
    skyBottom: "#d6ecf5",
    sun: "#fffbea",
    layers: ["#4f97b8", "#2f7396", "#1d5170"],
  },
  ARTS: {
    skyTop: "#c9a6d4",
    skyBottom: "#efe2f2",
    sun: "#fff6ea",
    layers: ["#a57fb3", "#7f5a91", "#583b6b"],
  },
  WORKSHOP: {
    skyTop: "#d4b07c",
    skyBottom: "#f2e5cf",
    sun: "#fff6e2",
    layers: ["#b08a5a", "#88663f", "#5e452a"],
  },
  WELLNESS: {
    skyTop: "#b5cfc4",
    skyBottom: "#eaf2ee",
    sun: "#fffdf0",
    layers: ["#94b3a6", "#6f9284", "#4b6b5f"],
  },
  SPORTS: {
    skyTop: "#f0b27a",
    skyBottom: "#fbe0c6",
    sun: "#fff3df",
    layers: ["#d48a52", "#a9633a", "#7a4426"],
  },
  FAMILY: {
    skyTop: "#f2c48d",
    skyBottom: "#fbe8cf",
    sun: "#fff7e8",
    layers: ["#d9a567", "#b37d47", "#82552f"],
  },
};

/** Deterministic 0..1 numbers from a seed string (same slug → same picture). */
const randomFrom = (seed: string) => {
  const bytes = createHash("sha256").update(seed).digest();
  let index = 0;
  return () => {
    const value = bytes[index % bytes.length] ?? 0;
    index += 1;
    return value / 255;
  };
};

/** One smooth hill line across the picture, closed at the bottom. */
const hillPath = (baseline: number, amplitude: number, next: () => number) => {
  const points = Array.from({ length: 5 }, (_, i) => ({
    x: (WIDTH / 4) * i,
    y: baseline + (next() - 0.5) * amplitude,
  }));
  const [first, ...rest] = points;
  const curve = rest
    .map((point, i) => {
      const previous = points[i] ?? point;
      const midX = (previous.x + point.x) / 2;
      return `C ${midX} ${previous.y}, ${midX} ${point.y}, ${point.x} ${point.y}`;
    })
    .join(" ");
  return `M ${first?.x ?? 0} ${first?.y ?? baseline} ${curve} L ${WIDTH} ${HEIGHT} L 0 ${HEIGHT} Z`;
};

/** The SVG for one demo photo of a listing (`variant` 0, 1, 2, …). */
export const seedPhotoSvg = (input: {
  slug: string;
  category: string;
  variant: number;
}) => {
  const palette = PALETTES[input.category] ?? DESERT;
  const next = randomFrom(`${input.slug}:${input.variant}`);
  const sunX = 160 + next() * (WIDTH - 320);
  const sunY = 140 + next() * 220;
  const sunR = 60 + next() * 50;
  const [near, middle, far] = palette.layers;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${palette.skyTop}"/>
      <stop offset="1" stop-color="${palette.skyBottom}"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${palette.sun}" stop-opacity="0.9"/>
      <stop offset="1" stop-color="${palette.sun}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#sky)"/>
  <circle cx="${sunX}" cy="${sunY}" r="${sunR * 2.4}" fill="url(#glow)"/>
  <circle cx="${sunX}" cy="${sunY}" r="${sunR}" fill="${palette.sun}"/>
  <path d="${hillPath(HEIGHT * 0.55, 140, next)}" fill="${near}" opacity="0.75"/>
  <path d="${hillPath(HEIGHT * 0.68, 120, next)}" fill="${middle}" opacity="0.9"/>
  <path d="${hillPath(HEIGHT * 0.82, 90, next)}" fill="${far}"/>
</svg>`;
};

/** PNG bytes of one demo photo: a real image file, as a host would upload. */
export const renderSeedPhoto = (input: {
  slug: string;
  category: string;
  variant: number;
}) =>
  sharp(Buffer.from(seedPhotoSvg(input)))
    .png()
    .toBuffer();

/** 2 or 3 photos per listing, decided by its slug. */
export const seedPhotoCount = (slug: string) =>
  2 + ((createHash("sha256").update(slug).digest()[0] ?? 0) % 2);

/**
 * Gives every listing that has no photos its demo photos, through the real
 * upload + attach path. Listings that already have photos are left alone,
 * so running it twice changes nothing.
 */
export const seedListingPhotos = async () => {
  const listings = await db
    .select({
      id: experience.id,
      hostId: experience.hostId,
      slug: experience.slug,
      category: experience.category,
    })
    .from(experience)
    .where(sql`cardinality(${experience.images}) = 0`)
    .orderBy(experience.slug);

  let photos = 0;
  for (const listing of listings) {
    const keys: string[] = [];
    for (
      let variant = 0;
      variant < seedPhotoCount(listing.slug);
      variant += 1
    ) {
      const bytes = await renderSeedPhoto({ ...listing, variant });
      const created = await createUpload({ ownerId: listing.hostId, bytes });
      keys.push(created.key);
    }

    const attached = await db.transaction(async (tx) => {
      /* Locked, then re-checked: a host who saved photos meanwhile keeps them. */
      const [current] = await tx
        .select({ images: experience.images })
        .from(experience)
        .where(eq(experience.id, listing.id))
        .for("update");
      if (!current || current.images.length > 0) return false;

      await syncAttachedUploads(tx, {
        ownerId: listing.hostId,
        targetType: LISTING_UPLOAD_TARGET,
        targetId: listing.id,
        keys,
      });
      await tx
        .update(experience)
        .set({ images: keys })
        .where(eq(experience.id, listing.id));
      return true;
    });
    if (attached) {
      photos += keys.length;
    } else {
      /* Not needed after all: the unused demo photos go at once. */
      for (const key of keys) {
        await deleteOwnUpload({ ownerId: listing.hostId, key });
      }
    }
  }

  return { listings: listings.length, photos };
};
