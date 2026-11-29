import { eq, sql } from "drizzle-orm";

import {
  BookingStatus,
  BPS_DENOMINATOR,
  MoneyMovementType,
  NotificationType,
  PaymentStatus,
  SERVICE_FEE_BPS,
} from "@workspace/shared/constants";

import * as schema from "../../schema";
import { seedReviews, seedUsers } from "./users";

import type { Tx } from "./index";
import type { SeedUserKey } from "./users";

type ExperienceRow = typeof schema.experience.$inferSelect;
type SlotRow = typeof schema.availabilitySlot.$inferSelect;

/** Simulated money: every seeded payment row is marked with this provider. */
const SANDBOX_PROVIDER = "sandbox";

interface Plan {
  guest: SeedUserKey;
  slug: string;
  guests: number;
  status: BookingStatus;
  /** Index into the experience's slots: 0 is the past session, 1+ are upcoming. */
  slot: number;
}

const completed = (guest: SeedUserKey, slug: string, guests = 2): Plan => ({
  guest,
  slug,
  guests,
  status: BookingStatus.COMPLETED,
  slot: 0,
});

const PLANS: Plan[] = [
  completed("guest", "diriyah-at-turaif-heritage-walk"),
  completed("sara", "diriyah-at-turaif-heritage-walk", 3),
  completed("khalid", "edge-of-the-world-sunset-hike"),
  completed("noura", "edge-of-the-world-sunset-hike", 1),
  completed("guest", "al-balad-old-jeddah-walking-tour"),
  completed("noura", "al-balad-old-jeddah-walking-tour"),
  completed("sara", "jeddah-corniche-family-cycling", 4),
  completed("khalid", "red-sand-dunes-stargazing-camp", 4),
  completed("noura", "red-sea-snorkelling-boat-trip"),
  completed("guest", "alula-hegra-and-elephant-rock"),
  completed("khalid", "abha-rijal-almaa-village-day", 3),
  completed("sara", "doha-souq-waqif-and-falcon-souq"),
  {
    guest: "guest",
    slug: "edge-of-the-world-sunset-hike",
    guests: 2,
    status: BookingStatus.CONFIRMED,
    slot: 2,
  },
  {
    guest: "guest",
    slug: "red-sea-snorkelling-boat-trip",
    guests: 3,
    status: BookingStatus.CONFIRMED,
    slot: 3,
  },
  {
    guest: "sara",
    slug: "women-only-pottery-studio-khobar",
    guests: 1,
    status: BookingStatus.CONFIRMED,
    slot: 1,
  },
  {
    guest: "guest",
    slug: "najdi-home-cooking-class",
    guests: 2,
    status: BookingStatus.CANCELLED,
    slot: 2,
  },
];

const bookingCode = (index: number) =>
  `VYB-${(index + 1).toString().padStart(6, "0")}`;

export const seedBookings = async (
  tx: Tx,
  { experiences, slots }: { experiences: ExperienceRow[]; slots: SlotRow[] },
) => {
  let reviewIndex = 0;

  for (const [index, plan] of PLANS.entries()) {
    const experience = experiences.find((e) => e.slug === plan.slug);
    const slot = slots
      .filter((s) => s.experienceId === experience?.id)
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[plan.slot];

    if (!experience || !slot) {
      throw new Error(`Seed plan references a missing listing: ${plan.slug}`);
    }

    const guestId = seedUsers[plan.guest].id;
    const subtotal = experience.priceHalalas * plan.guests;
    const fee = Math.round((subtotal * SERVICE_FEE_BPS) / BPS_DENOMINATOR);
    const total = subtotal + fee;
    const isCancelled = plan.status === BookingStatus.CANCELLED;
    const isCompleted = plan.status === BookingStatus.COMPLETED;
    const createdAt = new Date(slot.startsAt.getTime() - 5 * 86_400_000);

    const [booking] = await tx
      .insert(schema.booking)
      .values({
        code: bookingCode(index),
        guestId,
        hostId: experience.hostId,
        experienceId: experience.id,
        slotId: slot.id,
        guests: plan.guests,
        unitPriceHalalas: experience.priceHalalas,
        subtotalHalalas: subtotal,
        serviceFeeHalalas: fee,
        totalHalalas: total,
        refundedHalalas: isCancelled ? total : 0,
        currency: experience.currency,
        titleAr: experience.titleAr,
        titleEn: experience.titleEn,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        timezone: experience.timezone,
        cancellationPolicy: experience.cancellationPolicy,
        status: plan.status,
        confirmedAt: createdAt,
        completedAt: isCompleted ? slot.endsAt : null,
        cancelledAt: isCancelled ? new Date() : null,
        cancelledById: isCancelled ? guestId : null,
        createdAt,
      })
      .returning();

    if (!booking) continue;

    const [payment] = await tx
      .insert(schema.payment)
      .values({
        bookingId: booking.id,
        userId: guestId,
        amountHalalas: total,
        refundedHalalas: isCancelled ? total : 0,
        currency: experience.currency,
        provider: SANDBOX_PROVIDER,
        providerRef: `sandbox_pay_${booking.code}`,
        method: "mada",
        status: isCancelled ? PaymentStatus.REFUNDED : PaymentStatus.PAID,
        createdAt,
      })
      .returning();

    if (!payment) continue;

    await tx.insert(schema.moneyMovement).values([
      {
        type: MoneyMovementType.CAPTURE,
        paymentId: payment.id,
        bookingId: booking.id,
        provider: SANDBOX_PROVIDER,
        providerRef: `sandbox_cap_${booking.code}`,
        currency: experience.currency,
        amountHalalas: total,
        operationKey: `seed:capture:${booking.code}`,
        createdAt,
      },
      ...(isCancelled
        ? [
            {
              type: MoneyMovementType.REFUND,
              paymentId: payment.id,
              bookingId: booking.id,
              provider: SANDBOX_PROVIDER,
              providerRef: `sandbox_ref_${booking.code}`,
              currency: experience.currency,
              amountHalalas: total,
              operationKey: `seed:refund:${booking.code}`,
            },
          ]
        : []),
    ]);

    if (plan.status === BookingStatus.CONFIRMED) {
      /* Atomic delta — the seats CHECK would reject an oversell even here. */
      await tx
        .update(schema.availabilitySlot)
        .set({
          seatsLeft: sql`${schema.availabilitySlot.seatsLeft} - ${plan.guests}`,
        })
        .where(eq(schema.availabilitySlot.id, slot.id));
      await tx.insert(schema.notification).values({
        userId: guestId,
        type: NotificationType.BOOKING_CONFIRMED,
        data: {
          bookingId: booking.id,
          titleAr: booking.titleAr,
          titleEn: booking.titleEn,
        },
        link: "/trips",
      });
    }

    if (isCompleted) {
      const review = seedReviews[reviewIndex % seedReviews.length];
      reviewIndex += 1;

      if (review) {
        await tx.insert(schema.review).values({
          bookingId: booking.id,
          experienceId: experience.id,
          authorId: guestId,
          rating: review.rating,
          comment: review.comment,
          createdAt: new Date(slot.endsAt.getTime() + 86_400_000),
        });
      }
    }
  }

  /* Denormalised counters derived from the rows just written. */
  await tx.execute(sql`
    UPDATE experience e SET
      review_count = s.reviews,
      rating_average = s.rating,
      booking_count = s.bookings
    FROM (
      SELECT
        x.id,
        (SELECT count(*) FROM review r WHERE r.experience_id = x.id)::int AS reviews,
        coalesce((SELECT round(avg(r.rating)::numeric, 2) FROM review r WHERE r.experience_id = x.id), 0)::real AS rating,
        (SELECT count(*) FROM booking b WHERE b.experience_id = x.id AND b.status IN ('CONFIRMED', 'COMPLETED'))::int AS bookings
      FROM experience x
    ) s
    WHERE s.id = e.id
  `);

  return PLANS.length;
};
