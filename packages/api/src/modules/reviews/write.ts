import { and, eq, isNull } from "@workspace/db";
import { booking, experience, review } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { BookingStatus, NotificationType } from "@workspace/shared/constants";

import { notify } from "../notifications/notify";
import { lockExperience, refreshRating } from "./aggregate";
import { reviewError } from "./errors";
import { REVIEW_EDIT_WINDOW_HOURS, REVIEW_WINDOW_DAYS } from "./schema";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** The window starts at the later of the session end and the completion stamp. */
export const reviewDeadline = (completedAt: Date | null, endsAt: Date) =>
  new Date(
    Math.max(completedAt?.getTime() ?? 0, endsAt.getTime()) +
      REVIEW_WINDOW_DAYS * DAY_MS,
  );

export const editDeadline = (createdAt: Date) =>
  new Date(createdAt.getTime() + REVIEW_EDIT_WINDOW_HOURS * HOUR_MS);

/**
 * A guest reviews THEIR OWN COMPLETED booking, once, inside the window.
 * One transaction: listing locked, review inserted (unique per booking), aggregate
 * recomputed from visible reviews, host notified. Someone else's booking is a 404.
 */
export const createReview = ({
  userId,
  bookingId,
  rating,
  comment,
  now = new Date(),
}: {
  userId: string;
  bookingId: string;
  rating: number;
  comment: string;
  now?: Date;
}) =>
  db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        id: booking.id,
        guestId: booking.guestId,
        hostId: booking.hostId,
        experienceId: booking.experienceId,
        status: booking.status,
        completedAt: booking.completedAt,
        endsAt: booking.endsAt,
        titleAr: booking.titleAr,
        titleEn: booking.titleEn,
        slug: experience.slug,
      })
      .from(booking)
      .innerJoin(experience, eq(experience.id, booking.experienceId))
      .where(eq(booking.id, bookingId));

    if (!row || row.guestId !== userId) throw reviewError("notFound");
    /* A host can mark a session complete when it starts: no review until it has ended. */
    if (row.status !== BookingStatus.COMPLETED || now < row.endsAt) {
      throw reviewError("notCompleted");
    }
    if (now > reviewDeadline(row.completedAt, row.endsAt)) {
      throw reviewError("windowClosed");
    }

    await lockExperience(tx, row.experienceId);

    const [created] = await tx
      .insert(review)
      .values({
        bookingId: row.id,
        experienceId: row.experienceId,
        authorId: userId,
        rating,
        comment,
      })
      .onConflictDoNothing({ target: review.bookingId })
      .returning();

    if (!created) throw reviewError("alreadyReviewed");

    await refreshRating(tx, row.experienceId);
    await notify(tx, {
      userId: row.hostId,
      type: NotificationType.REVIEW_RECEIVED,
      data: {
        event: "review.received",
        reviewId: created.id,
        experienceId: row.experienceId,
        slug: row.slug,
        rating,
        titleAr: row.titleAr,
        titleEn: row.titleEn,
      },
      link: "/host/reviews",
    });

    return created;
  });

/** The author edits their own visible review inside the short edit window. */
export const editReview = ({
  userId,
  reviewId,
  rating,
  comment,
  now = new Date(),
}: {
  userId: string;
  reviewId: string;
  rating: number;
  comment: string;
  now?: Date;
}) =>
  db.transaction(async (tx) => {
    const [target] = await tx
      .select({
        experienceId: review.experienceId,
        authorId: review.authorId,
      })
      .from(review)
      .where(eq(review.id, reviewId));

    if (!target || target.authorId !== userId) throw reviewError("notFound");

    await lockExperience(tx, target.experienceId);

    const [current] = await tx
      .select({ createdAt: review.createdAt, hidden: review.hidden })
      .from(review)
      .where(and(eq(review.id, reviewId), eq(review.authorId, userId)))
      .for("update");

    if (!current) throw reviewError("notFound");
    if (current.hidden) throw reviewError("hidden");
    if (now > editDeadline(current.createdAt)) {
      throw reviewError("editWindowClosed");
    }

    const [updated] = await tx
      .update(review)
      .set({ rating, comment })
      .where(eq(review.id, reviewId))
      .returning();

    await refreshRating(tx, target.experienceId);

    return updated;
  });

/** The listing's host answers a visible review, once. */
export const replyToReview = ({
  hostId,
  reviewId,
  reply,
  now = new Date(),
}: {
  hostId: string;
  reviewId: string;
  reply: string;
  now?: Date;
}) =>
  db.transaction(async (tx) => {
    const [target] = await tx
      .select({
        authorId: review.authorId,
        hostId: experience.hostId,
        experienceId: experience.id,
        slug: experience.slug,
        titleAr: experience.titleAr,
        titleEn: experience.titleEn,
      })
      .from(review)
      .innerJoin(experience, eq(experience.id, review.experienceId))
      .where(eq(review.id, reviewId));

    /* Not the listing's host (an admin included): same 404 as an unknown review. */
    if (!target || target.hostId !== hostId) throw reviewError("notFound");

    const [updated] = await tx
      .update(review)
      .set({ hostReply: reply, hostRepliedAt: now })
      .where(
        and(
          eq(review.id, reviewId),
          eq(review.hidden, false),
          isNull(review.hostReply),
        ),
      )
      .returning();

    if (!updated) {
      const [existing] = await tx
        .select({ hidden: review.hidden })
        .from(review)
        .where(eq(review.id, reviewId));

      throw reviewError(existing?.hidden ? "hidden" : "alreadyReplied");
    }

    await notify(tx, {
      userId: target.authorId,
      type: NotificationType.REVIEW_RECEIVED,
      data: {
        event: "review.reply",
        reviewId,
        experienceId: target.experienceId,
        slug: target.slug,
        titleAr: target.titleAr,
        titleEn: target.titleEn,
      },
      link: `/experiences/${target.slug}`,
    });

    return updated;
  });
