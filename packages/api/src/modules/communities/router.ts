import { Hono } from "hono";

import { auth } from "@workspace/auth/server";
import { UserRole } from "@workspace/shared/constants";

import {
  requireRole,
  requireUser,
  requireVerified,
  validate,
} from "../../middleware";
import {
  getCommunityBySlug,
  getCommunityFacets,
  listCommunities,
} from "./browse";
import { createCommunity } from "./create";
import { getFeed } from "./feed";
import {
  createComment,
  deleteComment,
  listComments,
  setLiked,
} from "./interactions";
import {
  joinCommunity,
  leaveCommunity,
  listMembers,
  removeMember,
  requireCommunity,
} from "./membership";
import { createPost, deletePost, editPost, setPinned } from "./posts";
import {
  commentParamSchema,
  commentsQuerySchema,
  createCommentSchema,
  createCommunitySchema,
  createPostSchema,
  detailQuerySchema,
  editPostSchema,
  listCommunitiesQuerySchema,
  localeQuerySchema,
  memberParamSchema,
  membersQuerySchema,
  postParamSchema,
  postsQuerySchema,
  slugParamSchema,
} from "./schema";
import { notFound } from "./sql";

import type { Context } from "hono";

/** Responses depend on moderation state and on who is asking: never shared-cached. */
const NO_STORE = "no-store";

const localeOf = (c: Context, requested?: string) => {
  const fromRequest: unknown = c.get("locale");

  return requested ?? (typeof fromRequest === "string" ? fromRequest : "ar");
};

/** Signed-in, active account or `null`: public routes read it only to mark "mine". */
const viewerOf = async (c: Context) => {
  const session = await auth.api.getSession({
    headers: c.req.raw.headers,
    query: { disableCookieCache: true },
  });
  const viewer = session?.user;

  return viewer && !viewer.banned && !viewer.deletedAt ? viewer.id : null;
};

/** Guards of every social write: a signed-in, active, verified account. */
const social = [requireUser, requireVerified] as const;

/**
 * communities API — mounted at `/api/communities`.
 * Reading communities and posts is public and PII-free; the member list is for members only
 * (who joins a community can say a lot about a person). Every write needs a signed-in, verified account
 * (leaving, deleting your own words and taking a like back only need a signed-in one),
 * and posting, commenting and liking need membership. Moderation belongs to the
 * community owner, inside their own community only.
 */
export const communitiesRouter = new Hono<{ Variables: { locale: string } }>()
  .get("/", validate("query", listCommunitiesQuerySchema), async (c) => {
    const { locale, ...input } = c.req.valid("query");

    c.header("Cache-Control", NO_STORE);
    return c.json(await listCommunities(input, localeOf(c, locale)));
  })
  .get("/facets", validate("query", localeQuerySchema), async (c) => {
    c.header("Cache-Control", NO_STORE);
    return c.json(
      await getCommunityFacets(localeOf(c, c.req.valid("query").locale)),
    );
  })
  .post(
    "/",
    ...social,
    requireRole(UserRole.HOST),
    validate("json", createCommunitySchema),
    async (c) =>
      c.json(await createCommunity(c.var.user.id, c.req.valid("json")), 201),
  )
  /* ── posts, comments, likes (addressed by id; ownership is checked inside) ── */
  .patch(
    "/posts/:postId",
    ...social,
    validate("param", postParamSchema),
    validate("json", editPostSchema),
    async (c) =>
      c.json(
        await editPost(
          c.req.valid("param").postId,
          c.var.user.id,
          c.req.valid("json").body,
          localeOf(c),
        ),
      ),
  )
  .delete(
    "/posts/:postId",
    requireUser,
    validate("param", postParamSchema),
    async (c) =>
      c.json(await deletePost(c.req.valid("param").postId, c.var.user.id)),
  )
  .put(
    "/posts/:postId/like",
    ...social,
    validate("param", postParamSchema),
    async (c) =>
      c.json(await setLiked(c.req.valid("param").postId, c.var.user.id, true)),
  )
  .delete(
    "/posts/:postId/like",
    requireUser,
    validate("param", postParamSchema),
    async (c) =>
      c.json(await setLiked(c.req.valid("param").postId, c.var.user.id, false)),
  )
  .put(
    "/posts/:postId/pin",
    ...social,
    validate("param", postParamSchema),
    async (c) =>
      c.json(await setPinned(c.req.valid("param").postId, c.var.user.id, true)),
  )
  .delete(
    "/posts/:postId/pin",
    ...social,
    validate("param", postParamSchema),
    async (c) =>
      c.json(
        await setPinned(c.req.valid("param").postId, c.var.user.id, false),
      ),
  )
  .get(
    "/posts/:postId/comments",
    validate("param", postParamSchema),
    validate("query", commentsQuerySchema),
    async (c) => {
      c.header("Cache-Control", NO_STORE);
      return c.json(
        await listComments(
          c.req.valid("param").postId,
          await viewerOf(c),
          c.req.valid("query").cursor,
        ),
      );
    },
  )
  .post(
    "/posts/:postId/comments",
    ...social,
    validate("param", postParamSchema),
    validate("json", createCommentSchema),
    async (c) =>
      c.json(
        await createComment(
          c.req.valid("param").postId,
          c.var.user.id,
          c.req.valid("json").body,
        ),
        201,
      ),
  )
  .delete(
    "/comments/:commentId",
    requireUser,
    validate("param", commentParamSchema),
    async (c) =>
      c.json(
        await deleteComment(c.req.valid("param").commentId, c.var.user.id),
      ),
  )
  /* ── one community ── */
  .get(
    "/:slug",
    validate("param", slugParamSchema),
    validate("query", detailQuerySchema),
    async (c) => {
      const { locale, cursor } = c.req.valid("query");
      const detail = await getCommunityBySlug(
        c.req.valid("param").slug,
        localeOf(c, locale),
        await viewerOf(c),
        cursor,
      );

      if (!detail) throw notFound();

      c.header("Cache-Control", NO_STORE);
      return c.json(detail);
    },
  )
  .get(
    "/:slug/posts",
    validate("param", slugParamSchema),
    validate("query", postsQuerySchema),
    async (c) => {
      const target = await requireCommunity(c.req.valid("param").slug);

      c.header("Cache-Control", NO_STORE);
      return c.json(
        await getFeed(
          target.id,
          await viewerOf(c),
          localeOf(c),
          c.req.valid("query").cursor,
        ),
      );
    },
  )
  .post(
    "/:slug/posts",
    ...social,
    validate("param", slugParamSchema),
    validate("json", createPostSchema),
    async (c) =>
      c.json(
        await createPost(
          c.req.valid("param").slug,
          c.var.user.id,
          c.req.valid("json"),
          localeOf(c),
        ),
        201,
      ),
  )
  .get(
    "/:slug/members",
    requireUser,
    validate("param", slugParamSchema),
    validate("query", membersQuerySchema),
    async (c) =>
      c.json(
        await listMembers(
          c.req.valid("param").slug,
          c.req.valid("query").page,
          c.var.user.id,
        ),
      ),
  )
  .delete(
    "/:slug/members/:userId",
    ...social,
    validate("param", memberParamSchema),
    async (c) => {
      const { slug, userId } = c.req.valid("param");

      return c.json(await removeMember(slug, c.var.user.id, userId));
    },
  )
  .put(
    "/:slug/membership",
    ...social,
    validate("param", slugParamSchema),
    async (c) =>
      c.json(await joinCommunity(c.req.valid("param").slug, c.var.user.id)),
  )
  .delete(
    "/:slug/membership",
    requireUser,
    validate("param", slugParamSchema),
    async (c) =>
      c.json(await leaveCommunity(c.req.valid("param").slug, c.var.user.id)),
  );
