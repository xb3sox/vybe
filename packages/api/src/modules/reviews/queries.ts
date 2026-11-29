import { and, count, desc, eq, isNull } from "@workspace/db";
import { booking, experience, review, user } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { BookingStatus } from "@workspace/shared/constants";

import { publicName } from "../../lib/public-name";
import { reviewError } from "./errors";
import { ReviewState } from "./schema";
import { editDeadline, reviewDeadline } from "./write";

import type { HostReviewPageDto, OwnReviewDto, ReviewStateDto } from "./schema";

/** Guests are shown by first name only. */
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/** Where the guest stands with this booking's review. Not their booking: 404. */
export const getReviewState = async (
  userId: string,
  bookingId: string,
  now = new Date(),
): Promise<ReviewStateDto> => {
  const [row] = await db
    .select({
      guestId: booking.guestId,
      status: booking.status,
      completedAt: booking.completedAt,
      endsAt: booking.endsAt,
    })
    .from(booking)
    .where(eq(booking.id, bookingId));

  if (!row || row.guestId !== userId) throw reviewError("notFound");

  const [existing] = await db
    .select()
    .from(review)
    .where(eq(review.bookingId, bookingId));

  if (existing) {
    const until = editDeadline(existing.createdAt);
    const own: OwnReviewDto = {
      id: existing.id,
      rating: existing.rating,
      comment: existing.comment,
      createdAt: existing.createdAt.toISOString(),
      hidden: existing.hidden,
      canEdit: !existing.hidden && now <= until,
      editableUntil: until.toISOString(),
      hostReply: existing.hostReply,
      hostRepliedAt: existing.hostRepliedAt?.toISOString() ?? null,
    };

    return { state: ReviewState.REVIEWED, reviewableUntil: null, review: own };
  }

  if (row.status !== BookingStatus.COMPLETED || now < row.endsAt) {
    return {
      state: ReviewState.NOT_COMPLETED,
      reviewableUntil: null,
      review: null,
    };
  }

  const until = reviewDeadline(row.completedAt, row.endsAt);

  return {
    state: now > until ? ReviewState.WINDOW_CLOSED : ReviewState.ELIGIBLE,
    reviewableUntil: until.toISOString(),
    review: null,
  };
};

/** Visible reviews on the host's own listings, newest first. */
export const listHostReviews = async (
  hostId: string,
  {
    page,
    pageSize,
    unreplied,
  }: { page: number; pageSize: number; unreplied: boolean },
): Promise<HostReviewPageDto> => {
  const visible = and(eq(experience.hostId, hostId), eq(review.hidden, false));
  const where = and(visible, unreplied ? isNull(review.hostReply) : undefined);

  const [rows, totals, waiting] = await Promise.all([
    db
      .select({
        id: review.id,
        rating: review.rating,
        comment: review.comment,
        createdAt: review.createdAt,
        hostReply: review.hostReply,
        hostRepliedAt: review.hostRepliedAt,
        authorName: user.name,
        authorEmail: user.email,
        authorDeletedAt: user.deletedAt,
        experienceId: experience.id,
        slug: experience.slug,
        titleAr: experience.titleAr,
        titleEn: experience.titleEn,
      })
      .from(review)
      .innerJoin(experience, eq(experience.id, review.experienceId))
      .innerJoin(user, eq(user.id, review.authorId))
      .where(where)
      .orderBy(desc(review.createdAt), desc(review.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ value: count() })
      .from(review)
      .innerJoin(experience, eq(experience.id, review.experienceId))
      .where(where),
    db
      .select({ value: count() })
      .from(review)
      .innerJoin(experience, eq(experience.id, review.experienceId))
      .where(and(visible, isNull(review.hostReply))),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      rating: row.rating,
      comment: row.comment,
      createdAt: row.createdAt.toISOString(),
      authorName: row.authorDeletedAt
        ? ""
        : firstName(publicName(row.authorName, row.authorEmail)),
      experience: {
        id: row.experienceId,
        slug: row.slug,
        titleAr: row.titleAr,
        titleEn: row.titleEn,
      },
      hostReply: row.hostReply,
      hostRepliedAt: row.hostRepliedAt?.toISOString() ?? null,
    })),
    page,
    pageSize,
    total: totals[0]?.value ?? 0,
    unrepliedCount: waiting[0]?.value ?? 0,
  };
};
