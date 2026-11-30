/** Fixtures for the Operations tests: a paid charge, and a refund parked in REVIEW. */
import { makeBooking, makeExperience } from "./moderation";

import type { ModerationContext, SignedInUser } from "./moderation";

const HOUR = 3_600_000;

export interface OpsPeople {
  host: SignedInUser;
  guest: SignedInUser;
  /** Payment provider name the rows are written for. */
  provider: string;
}

/** A booking with one paid provider charge (status as given). */
export const makeCharge = async (
  ctx: ModerationContext,
  people: OpsPeople,
  status: "PAID" | "REVIEW",
) => {
  const { host, guest, provider } = people;
  const experience = await makeExperience(ctx, host.id, {
    status: "APPROVED",
  });
  const row = await makeBooking(ctx, { guestId: guest.id, experience });
  const ref = Math.random().toString(36).slice(2, 10);
  const [pay] = await ctx.db
    .insert(ctx.schema.payment)
    .values({
      bookingId: row.id,
      userId: guest.id,
      amountHalalas: row.totalHalalas,
      provider: provider,
      status: "PAID",
    })
    .returning();
  const [charge] = await ctx.db
    .insert(ctx.schema.bookingCharge)
    .values({
      bookingId: row.id,
      paymentId: pay?.id ?? "",
      userId: guest.id,
      kind: "INITIAL",
      status,
      amountHalalas: row.totalHalalas,
      provider: provider,
      providerRef: `inv_${ref}`,
      providerChargeRef: `ch_${ref}`,
      guests: row.guests,
      holdExpiresAt: new Date(Date.now() - 2 * HOUR),
      settledAt: new Date(Date.now() - 30 * HOUR),
    })
    .returning();
  if (!charge || !pay) throw new Error("charge not created");
  return { booking: row, payment: pay, charge };
};

/** A refund attempt that was SENT a day ago and never seen at the provider. */
export const makeReviewRefund = async (
  ctx: ModerationContext,
  people: OpsPeople,
  sentAgoMs = 26 * HOUR,
) => {
  const { booking, payment, charge } = await makeCharge(ctx, people, "PAID");
  const [refund] = await ctx.db
    .insert(ctx.schema.bookingRefund)
    .values({
      bookingId: booking.id,
      paymentId: payment.id,
      chargeId: charge.id,
      kind: "CANCEL",
      status: "REVIEW",
      provider: charge.provider,
      providerChargeRef: charge.providerChargeRef ?? "",
      amountHalalas: 10_000,
      baseRefundedHalalas: 0,
      postedAt: new Date(Date.now() - sentAgoMs),
      createdAt: new Date(Date.now() - sentAgoMs),
    })
    .returning();
  if (!refund) throw new Error("refund not created");
  return { booking, charge, refund };
};
