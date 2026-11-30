/**
 * Contract of the host API. Client-safe (no database imports): the wizard
 * validates each step with the very schemas the server enforces.
 * Money is integer halalas, days are YYYY-MM-DD, times are HH:mm in the
 * listing's time zone.
 */
import * as z from "zod";

import {
  AudienceTag,
  CancellationPolicy,
  enumValues,
  ExperienceCategory,
  HALALAS_PER_UNIT,
} from "@workspace/shared/constants";

import { CITY_NAMES } from "../experiences/cities";
import { isSaudiIban, normalizeIban } from "../payouts/iban";
import { daysBetween, isClock, isDay } from "./time";

export const MAX_LISTING_PHOTOS = 8;
export const MAX_LIST_ITEMS = 10;
export const MAX_GROUP_SIZE = 50;
/** A paid listing costs at least this much per person; 0 means free. */
export const MIN_PRICE_HALALAS = 10 * HALALAS_PER_UNIT;
export const MAX_PRICE_HALALAS = 50_000 * HALALAS_PER_UNIT;
export const MAX_SLOT_CAPACITY = 200;
/** One "add sessions" request creates at most this many sessions… */
export const MAX_SLOTS_PER_REQUEST = 60;
/** …over at most this many days. */
export const MAX_REPEAT_DAYS = 92;
/** Sessions can be scheduled this far ahead. */
export const MAX_SLOT_AHEAD_DAYS = 365;
export const MIN_PAYOUT_HALALAS = 50 * HALALAS_PER_UNIT;

export const CITY_KEYS = Object.keys(CITY_NAMES) as [string, ...string[]];
const UPLOAD_KEY = /^[a-z]+\/[A-Za-z0-9_-]{16,64}\.webp$/;

/** Accepts 05XXXXXXXX, 5XXXXXXXX, 9665… and +9665…; returns +9665XXXXXXXX. */
export const normalizeSaudiPhone = (value: string) => {
  const digits = value.replaceAll(/[\s\-()]/g, "").replace(/^\+/, "");
  if (/^9665\d{8}$/.test(digits)) return `+${digits}`;
  if (/^05\d{8}$/.test(digits)) return `+966${digits.slice(1)}`;
  if (/^5\d{8}$/.test(digits)) return `+966${digits}`;
  return value.trim();
};

const text = (max: number) => z.string().trim().max(max);
const lines = z.array(z.string().trim().min(1).max(120)).max(MAX_LIST_ITEMS);

export const becomeHostSchema = z.object({
  displayName: z.string().trim().min(2).max(60),
  bioAr: text(600),
  bioEn: text(600),
  city: z.enum(CITY_KEYS),
  phone: z
    .string()
    .transform(normalizeSaudiPhone)
    .pipe(z.string().regex(/^\+9665\d{8}$/)),
});
export type BecomeHostInput = z.input<typeof becomeHostSchema>;

/** Every editable listing field, with its hard limits (what a draft may hold). */
export const listingFieldsSchema = z.object({
  titleAr: text(80),
  titleEn: text(80),
  taglineAr: text(120),
  taglineEn: text(120),
  descriptionAr: text(4000),
  descriptionEn: text(4000),
  category: z.enum(enumValues(ExperienceCategory)),
  city: z.enum(CITY_KEYS),
  district: text(80),
  meetingPointAr: text(300),
  meetingPointEn: text(300),
  durationMinutes: z
    .number()
    .int()
    .min(15)
    .max(24 * 60),
  minGuests: z.number().int().min(1).max(MAX_GROUP_SIZE),
  maxGuests: z.number().int().min(1).max(MAX_GROUP_SIZE),
  priceHalalas: z.number().int().min(0).max(MAX_PRICE_HALALAS),
  includedAr: lines,
  includedEn: lines,
  audience: z.array(z.enum(enumValues(AudienceTag))).max(4),
  /* Only the flexible rule exists today (see `@workspace/payments/pricing`). */
  cancellationPolicy: z.literal(CancellationPolicy.FLEXIBLE),
  /** First-party upload keys, in display order. */
  images: z.array(z.string().regex(UPLOAD_KEY)).max(MAX_LISTING_PHOTOS),
});
export type ListingFields = z.infer<typeof listingFieldsSchema>;
export type ListingField = keyof ListingFields;

export const createListingSchema = listingFieldsSchema.partial().extend({
  titleAr: z.string().trim().min(2).max(80),
  category: z.enum(enumValues(ExperienceCategory)),
  city: z.enum(CITY_KEYS),
});

export const updateListingSchema = listingFieldsSchema.partial().extend({
  /** The version the client last read (optimistic lock). */
  version: z.number().int().min(1),
});

export const versionSchema = z.object({ version: z.number().int().min(1) });

/** What a listing needs before it can go to review. */
export const listingSubmitSchema = listingFieldsSchema
  .extend({
    titleAr: z.string().trim().min(4).max(80),
    titleEn: z.string().trim().min(4).max(80),
    descriptionAr: z.string().trim().min(40).max(4000),
    descriptionEn: z.string().trim().min(40).max(4000),
    meetingPointAr: z.string().trim().min(5).max(300),
    meetingPointEn: z.string().trim().min(5).max(300),
    images: z
      .array(z.string().regex(UPLOAD_KEY))
      .min(1)
      .max(MAX_LISTING_PHOTOS),
  })
  .refine((v) => v.maxGuests >= v.minGuests, { path: ["maxGuests"] })
  .refine((v) => v.priceHalalas === 0 || v.priceHalalas >= MIN_PRICE_HALALAS, {
    path: ["priceHalalas"],
  })
  .refine((v) => v.includedAr.length === v.includedEn.length, {
    path: ["includedEn"],
  });

export const WizardStep = {
  BASICS: "basics",
  DETAILS: "details",
  PRICING: "pricing",
  PHOTOS: "photos",
} as const;
export type WizardStep = (typeof WizardStep)[keyof typeof WizardStep];

export const WIZARD_STEPS = Object.values(WizardStep);

/** Which fields each wizard step owns. */
export const STEP_FIELDS: Record<WizardStep, ListingField[]> = {
  basics: ["titleAr", "titleEn", "taglineAr", "taglineEn", "category", "city"],
  details: [
    "descriptionAr",
    "descriptionEn",
    "district",
    "meetingPointAr",
    "meetingPointEn",
    "includedAr",
    "includedEn",
    "audience",
  ],
  pricing: [
    "priceHalalas",
    "durationMinutes",
    "minGuests",
    "maxGuests",
    "cancellationPolicy",
  ],
  photos: ["images"],
};

/** Fields that stop a listing from being submitted (empty = ready). */
export const getListingIssues = (values: unknown): ListingField[] => {
  const result = listingSubmitSchema.safeParse(values);
  if (result.success) return [];

  return [
    ...new Set(
      result.error.issues.map((issue) => String(issue.path[0]) as ListingField),
    ),
  ];
};

export const getStepIssues = (step: WizardStep, values: unknown) => {
  const fields = STEP_FIELDS[step];
  return getListingIssues(values).filter((field) => fields.includes(field));
};

const day = z.string().refine(isDay);

/** A session's own price: same rules as the listing price (0 = free, else at least the minimum). */
export const slotPriceSchema = z
  .number()
  .int()
  .min(0)
  .max(MAX_PRICE_HALALAS)
  .refine((v) => v === 0 || v >= MIN_PRICE_HALALAS);

export const createSlotsSchema = z
  .object({
    experienceId: z.string().min(1).max(64),
    /** First (or only) day, in the listing's time zone. */
    date: day,
    /** Start time on the listing's wall clock, HH:mm. */
    time: z.string().refine(isClock),
    capacity: z.number().int().min(1).max(MAX_SLOT_CAPACITY),
    /** Per person for these sessions; null / absent = the listing price. */
    priceHalalas: slotPriceSchema.nullable().optional(),
    repeat: z
      .object({
        weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
        until: day,
      })
      .optional(),
  })
  .refine(
    (v) =>
      !v.repeat ||
      (v.repeat.until >= v.date &&
        daysBetween(v.date, v.repeat.until) <= MAX_REPEAT_DAYS),
    { path: ["repeat", "until"] },
  );
export type CreateSlotsInput = z.infer<typeof createSlotsSchema>;

export const listSlotsQuerySchema = z.object({
  from: day.optional(),
  to: day.optional(),
  experienceId: z.string().min(1).max(64).optional(),
});

export const updateSlotSchema = z.object({
  capacity: z.number().int().min(1).max(MAX_SLOT_CAPACITY),
});

export const updateSlotPriceSchema = z.object({
  /** null = back to the listing price. */
  priceHalalas: slotPriceSchema.nullable(),
});

export const reasonSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

export const HostBookingsTab = {
  UPCOMING: "upcoming",
  TO_COMPLETE: "toComplete",
  PAST: "past",
  CANCELLED: "cancelled",
} as const;
export type HostBookingsTab =
  (typeof HostBookingsTab)[keyof typeof HostBookingsTab];

export const listBookingsQuerySchema = z.object({
  tab: z.enum(enumValues(HostBookingsTab)).optional(),
});

export const payoutDestinationSchema = z.object({
  holderName: z.string().trim().min(3).max(80),
  iban: z.string().transform(normalizeIban).refine(isSaudiIban),
});

export const requestPayoutSchema = z.object({
  amountHalalas: z.number().int().min(MIN_PAYOUT_HALALAS),
  /** Client-generated per request; a retry reuses it. */
  idempotencyKey: z.string().min(8).max(128),
});
