/**
 * Shared setup for the host / uploads / payouts integration tests: the
 * bookings fixtures (real Postgres, fake payment provider) plus the three
 * host-area routers and a throw-away uploads folder.
 */
import { Hono } from "hono";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { expect } from "vitest";

import { HOUR, setupBookingsTest } from "./bookings-fixtures";

import type { SignedInUser } from "./bookings-fixtures";

export const VALID_IBAN = "SA0380000000608010167519";

export const completeFields = (images: string[]) => ({
  titleAr: "عشاء تحت النجوم",
  titleEn: "Dinner under the stars",
  taglineAr: "",
  taglineEn: "",
  descriptionAr:
    "أمسية هادئة في الصحراء مع عشاء تقليدي وقهوة عربية وجلسة حول النار.",
  descriptionEn:
    "A calm desert evening with a traditional dinner, Arabic coffee and a fire.",
  category: "DESERT",
  city: "Riyadh",
  district: "Diriyah",
  meetingPointAr: "بوابة المخيم، طريق الدرعية",
  meetingPointEn: "Camp gate, Diriyah road",
  durationMinutes: 180,
  minGuests: 2,
  maxGuests: 8,
  priceHalalas: 25_000,
  includedAr: ["عشاء", "قهوة"],
  includedEn: ["Dinner", "Coffee"],
  audience: ["FAMILIES"],
  cancellationPolicy: "FLEXIBLE",
  images,
});

/** A real photo with GPS EXIF, as a phone would produce it. */
export const photoWithGps = (format: "jpeg" | "png" | "webp" = "jpeg") => {
  const image = sharp({
    create: {
      width: 640,
      height: 480,
      channels: 3,
      background: { r: 168, g: 64, b: 31 },
    },
  }).withExif({
    IFD0: { Make: "VybeCam", Model: "Test 1" },
    IFD3: {
      GPSLatitudeRef: "N",
      GPSLatitude: "24/1 42/1 49/1",
      GPSLongitudeRef: "E",
      GPSLongitude: "46/1 40/1 31/1",
    },
  });

  return image[format]().toBuffer();
};

export const setupHostTest = async (suffix: string) => {
  const base = await setupBookingsTest(suffix);
  const uploadsDir = await mkdtemp(path.join(tmpdir(), "vybe-uploads-"));
  Object.assign(process.env, {
    STORAGE_DRIVER: "local",
    UPLOADS_LOCAL_DIR: uploadsDir,
  });

  const { hostRouter } = await import("../modules/host/router");
  const { payoutsRouter } = await import("../modules/payouts/router");
  const { uploadsRouter } = await import("../modules/uploads/router");
  const earnings = await import("../modules/payouts/earnings");
  const payouts = await import("../modules/payouts/service");
  const uploads = await import("../modules/uploads/service");
  const { onError } = await import("../utils/on-error");
  const { localize } = await import("../middleware");

  const app = new Hono<{ Variables: { locale: string } }>()
    .basePath("/api")
    .use(localize)
    .route("/host", hostRouter)
    .route("/payouts", payoutsRouter)
    .route("/uploads", uploadsRouter)
    .onError(onError);

  const call = async (
    pathname: string,
    user: SignedInUser | null,
    init: { method?: string; json?: unknown; body?: BodyInit } = {},
  ): Promise<Response> =>
    app.request(`/api${pathname}`, {
      method: init.method ?? (init.json || init.body ? "POST" : "GET"),
      headers: {
        ...(user ? { cookie: user.cookie } : {}),
        ...(init.json ? { "content-type": "application/json" } : {}),
      },
      body: init.json ? JSON.stringify(init.json) : init.body,
    });

  /** Signed in, then the email is marked unverified (guards read the row fresh). */
  const signInUnverified = async (role: "GUEST" | "HOST" = "GUEST") => {
    const user = await base.signIn({ role });
    await base.db
      .update(base.schema.user)
      .set({ emailVerified: false })
      .where(base.orm.eq(base.schema.user.id, user.id));
    return user;
  };

  const uploadPhoto = async (user: SignedInUser | null, bytes?: Buffer) => {
    const form = new FormData();
    const data = bytes ?? (await photoWithGps());
    form.set("file", new File([new Uint8Array(data)], "photo.jpg"));
    return call("/uploads", user, { body: form });
  };

  const uploadKey = async (user: SignedInUser) => {
    const response = await uploadPhoto(user);
    expect(response.status).toBe(201);
    return ((await response.json()) as { key: string }).key;
  };

  /** A complete DRAFT listing owned by `host` (one photo), via the API. */
  const draftListing = async (host: SignedInUser) => {
    const created = await call("/host/listings", host, {
      json: { titleAr: "عشاء تحت النجوم", category: "DESERT", city: "Riyadh" },
    });
    expect(created.status).toBe(201);
    const draft = (await created.json()) as { id: string; version: number };
    const saved = await call(`/host/listings/${draft.id}`, host, {
      method: "PATCH",
      json: {
        ...completeFields([await uploadKey(host)]),
        version: draft.version,
      },
    });
    expect(saved.status).toBe(200);
    return (await saved.json()) as {
      id: string;
      version: number;
      status: string;
      fields: { images: string[] };
    };
  };

  /** A confirmed, paid booking whose session has already started. */
  const startedBooking = async (
    hostId: string,
    options: { guests?: number; priceHalalas?: number } = {},
  ) => {
    const listing = await base.createListing({
      hostId,
      priceHalalas: options.priceHalalas ?? 10_000,
    });
    const paid = await base.confirmedBooking(
      listing.slotId,
      options.guests ?? 2,
    );
    const past = new Date(Date.now() - 3 * HOUR);
    const ended = new Date(Date.now() - HOUR);
    await base.db
      .update(base.schema.availabilitySlot)
      .set({ startsAt: past, endsAt: ended })
      .where(base.orm.eq(base.schema.availabilitySlot.id, listing.slotId));
    await base.db
      .update(base.schema.booking)
      .set({ startsAt: past, endsAt: ended })
      .where(base.orm.eq(base.schema.booking.id, paid.bookingId));
    return { ...listing, ...paid };
  };

  const balanceOf = async (hostId: string) => {
    const [row] = await base.db
      .select()
      .from(base.schema.hostBalance)
      .where(base.orm.eq(base.schema.hostBalance.hostId, hostId));
    return row;
  };

  const cleanup = async () => {
    await rm(uploadsDir, { recursive: true, force: true });
    await base.db.$client.end();
  };

  return {
    ...base,
    hostApp: app,
    hostCall: call,
    uploadsDir,
    earnings,
    payouts,
    uploads,
    signInUnverified,
    uploadPhoto,
    uploadKey,
    draftListing,
    startedBooking,
    balanceOf,
    cleanup,
  };
};

export type HostTest = Awaited<ReturnType<typeof setupHostTest>>;
