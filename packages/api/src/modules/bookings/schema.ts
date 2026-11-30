import * as z from "zod";

import { RESTRICTED_AUDIENCES } from "../experiences/audience";

/** Party size bounds on the wire; the listing min/max is checked server-side. */
const guests = z.coerce.number().int().min(1).max(50);

export const quoteQuerySchema = z.object({
  slot: z.string().min(1).max(64),
  guests,
});

export const checkoutSchema = z.object({
  slotId: z.string().min(1).max(64),
  guests,
  /** Client-generated per checkout attempt; a retry reuses it. */
  idempotencyKey: z.string().min(8).max(128),
  /** The total the guest was shown (halalas). Never used as the price: a mismatch is a 409. */
  expectedTotalHalalas: z.number().int().min(0).max(100_000_000),
  currency: z.string().length(3),
  /** Restrictions the guest confirmed (women only, men only). Must cover the listing's current ones. */
  acknowledgedAudience: z
    .array(z.enum(RESTRICTED_AUDIENCES))
    .max(RESTRICTED_AUDIENCES.length)
    .optional(),
});

export const cancelSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const amendSchema = z.object({
  guests,
  version: z.number().int().min(1),
});

export const hostBookingsQuerySchema = z.object({
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
});
