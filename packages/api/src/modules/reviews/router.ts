import { Hono } from "hono";

import {
  requireRole,
  requireUser,
  requireVerified,
  validate,
} from "../../middleware";
import { getReviewState, listHostReviews } from "./queries";
import {
  bookingIdParamSchema,
  createReviewSchema,
  editReviewSchema,
  hostReviewsQuerySchema,
  replyReviewSchema,
  reviewIdParamSchema,
} from "./schema";
import { createReview, editReview, replyToReview } from "./write";

/**
 * reviews API — mounted at `/api/reviews`. Public reading of a listing's reviews lives in
 * `/api/experiences/:slug/reviews`; this router is the signed-in side.
 * Writes: requireUser → requireVerified. Ownership is checked inside the service
 * (someone else's booking / review answers 404 like an unknown one).
 */
export const reviewsRouter = new Hono()
  .get(
    "/booking/:bookingId",
    requireUser,
    validate("param", bookingIdParamSchema),
    async (c) =>
      c.json(
        await getReviewState(c.var.user.id, c.req.valid("param").bookingId),
      ),
  )
  .get(
    "/host",
    requireUser,
    requireRole("HOST"),
    validate("query", hostReviewsQuerySchema),
    async (c) =>
      c.json(await listHostReviews(c.var.user.id, c.req.valid("query"))),
  )
  .post(
    "/",
    requireUser,
    requireVerified,
    validate("json", createReviewSchema),
    async (c) => {
      const created = await createReview({
        userId: c.var.user.id,
        ...c.req.valid("json"),
      });

      return c.json({ id: created.id }, 201);
    },
  )
  .patch(
    "/:id",
    requireUser,
    requireVerified,
    validate("param", reviewIdParamSchema),
    validate("json", editReviewSchema),
    async (c) => {
      const updated = await editReview({
        userId: c.var.user.id,
        reviewId: c.req.valid("param").id,
        ...c.req.valid("json"),
      });

      return c.json({ id: updated?.id });
    },
  )
  .post(
    "/:id/reply",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    validate("param", reviewIdParamSchema),
    validate("json", replyReviewSchema),
    async (c) => {
      const updated = await replyToReview({
        hostId: c.var.user.id,
        reviewId: c.req.valid("param").id,
        reply: c.req.valid("json").reply,
      });

      return c.json({ id: updated?.id }, 201);
    },
  );
