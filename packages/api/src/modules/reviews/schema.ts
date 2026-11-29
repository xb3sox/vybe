import * as z from "zod";

import { plainText } from "../../lib/plain-text";

/** A guest can review a completed booking for this long after it completed. */
export const REVIEW_WINDOW_DAYS = 30;
/** The author can edit a review for this long after writing it. */
export const REVIEW_EDIT_WINDOW_HOURS = 24;
export const REVIEW_COMMENT_MIN = 10;
export const REVIEW_COMMENT_MAX = 1000;
export const REVIEW_REPLY_MIN = 2;
export const REVIEW_REPLY_MAX = 600;
export const HOST_REVIEWS_PAGE_SIZE = 10;

const idSchema = z.string().min(1).max(64);

export const createReviewSchema = z.object({
  bookingId: idSchema,
  rating: z.number().int().min(1).max(5),
  comment: plainText(REVIEW_COMMENT_MIN, REVIEW_COMMENT_MAX),
});

export const editReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: plainText(REVIEW_COMMENT_MIN, REVIEW_COMMENT_MAX),
});

export const replyReviewSchema = z.object({
  reply: plainText(REVIEW_REPLY_MIN, REVIEW_REPLY_MAX),
});

export const reviewIdParamSchema = z.object({ id: idSchema });
export const bookingIdParamSchema = z.object({ bookingId: idSchema });

export const hostReviewsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(30)
    .default(HOST_REVIEWS_PAGE_SIZE),
  unreplied: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

export const ReviewState = {
  /** The guest can write the review now. */
  ELIGIBLE: "ELIGIBLE",
  /** The session has not been completed yet. */
  NOT_COMPLETED: "NOT_COMPLETED",
  /** Completed, but the review window has closed. */
  WINDOW_CLOSED: "WINDOW_CLOSED",
  /** Already reviewed: `review` carries it. */
  REVIEWED: "REVIEWED",
} as const;
export type ReviewState = (typeof ReviewState)[keyof typeof ReviewState];

export interface OwnReviewDto {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  hidden: boolean;
  canEdit: boolean;
  editableUntil: string;
  hostReply: string | null;
  hostRepliedAt: string | null;
}

export interface ReviewStateDto {
  state: ReviewState;
  /** Last moment the review can still be written (ELIGIBLE only). */
  reviewableUntil: string | null;
  review: OwnReviewDto | null;
}

export interface HostReviewDto {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  authorName: string;
  experience: { id: string; slug: string; titleAr: string; titleEn: string };
  hostReply: string | null;
  hostRepliedAt: string | null;
}

export interface HostReviewPageDto {
  items: HostReviewDto[];
  page: number;
  pageSize: number;
  total: number;
  /** Visible reviews still waiting for a reply (all pages). */
  unrepliedCount: number;
}
