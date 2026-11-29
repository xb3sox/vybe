/**
 * Turns an outbox row into a deliverable message at SEND time: reads the recipient
 * (address and name never live in the outbox), re-checks that the email still makes
 * sense (a reminder for a booking cancelled meanwhile is dropped) and adds the
 * meeting point only for guests whose booking is live.
 */
import { eq } from "@workspace/db";
import {
  availabilitySlot,
  booking,
  experience,
  review,
  user,
} from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { BookingStatus, SlotStatus } from "@workspace/shared/constants";

import { appUrl } from "../bookings/provider";

import type { Delivery } from "./outbox";
import type { EmailOutbox } from "@workspace/db/schema";
import type { EmailTemplate } from "@workspace/email";

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

const LIVE = new Set<string>([
  BookingStatus.CONFIRMED,
  BookingStatus.COMPLETED,
]);

const loadBooking = async (bookingId: unknown) => {
  if (typeof bookingId !== "string") return null;
  const [row] = await db
    .select({
      status: booking.status,
      guestId: booking.guestId,
      startsAt: booking.startsAt,
      endsAt: booking.endsAt,
      totalHalalas: booking.totalHalalas,
      refundedHalalas: booking.refundedHalalas,
      slotStatus: availabilitySlot.status,
      meetingPointAr: experience.meetingPointAr,
      meetingPointEn: experience.meetingPointEn,
    })
    .from(booking)
    .innerJoin(experience, eq(experience.id, booking.experienceId))
    .innerJoin(availabilitySlot, eq(availabilitySlot.id, booking.slotId))
    .where(eq(booking.id, bookingId));
  return row ?? null;
};

const loadUserName = async (userId: string) => {
  const [row] = await db
    .select({ name: user.name })
    .from(user)
    .where(eq(user.id, userId));
  return row ? firstName(row.name) : "";
};

/** Returns null when there is nothing (left) to send: the row is marked SKIPPED. */
export const buildMessage = async (
  row: EmailOutbox,
  now: Date = new Date(),
): Promise<Delivery | null> => {
  const [recipient] = await db
    .select({
      email: user.email,
      name: user.name,
      banned: user.banned,
      deletedAt: user.deletedAt,
    })
    .from(user)
    .where(eq(user.id, row.userId));
  if (!recipient || recipient.deletedAt || recipient.banned) return null;

  const template = row.template as EmailTemplate;
  const variables: Record<string, unknown> = {
    ...row.data,
    origin: appUrl(),
    name: firstName(recipient.name),
  };

  if (
    template === "booking-confirmed" ||
    template === "booking-reminder" ||
    template === "review-request" ||
    template === "host-new-booking" ||
    template === "host-booking-cancelled"
  ) {
    const current = await loadBooking(row.data.bookingId);
    if (!current) return null;

    /* A cancelled session never discloses its meeting point, even if its bookings are still being refunded. */
    const guestTemplate =
      template === "booking-confirmed" || template === "booking-reminder";
    if (guestTemplate) {
      if (current.slotStatus === SlotStatus.CANCELLED) return null;
      if (current.guestId !== row.userId) return null;
    }
    if (template === "booking-reminder") {
      if (current.status !== "CONFIRMED") return null;
      /* Delayed delivery: no reminder once the session has started. */
      if (current.startsAt.getTime() <= now.getTime()) return null;
    }
    if (
      (template === "booking-confirmed" || template === "host-new-booking") &&
      !LIVE.has(current.status)
    ) {
      return null;
    }
    if (template === "review-request") {
      if (current.status !== "COMPLETED") return null;
      if (current.endsAt.getTime() > now.getTime()) return null;
      if (
        current.totalHalalas > 0 &&
        current.refundedHalalas >= current.totalHalalas
      ) {
        return null;
      }
      const [existing] = await db
        .select({ id: review.id })
        .from(review)
        .where(eq(review.bookingId, String(row.data.bookingId)));
      if (existing) return null;
    }
    if (template === "booking-confirmed" || template === "booking-reminder") {
      variables.meetingPointAr = current.meetingPointAr;
      variables.meetingPointEn = current.meetingPointEn;
    }
    if (
      template === "host-new-booking" ||
      template === "host-booking-cancelled"
    ) {
      variables.guestName = await loadUserName(current.guestId);
    }
  }

  return {
    id: row.id,
    to: recipient.email,
    template,
    locale: row.locale === "en" ? "en" : "ar",
    variables,
  };
};
