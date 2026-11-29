import { Hono } from "hono";

import { requireUser, requireVerified, validate } from "../../middleware";
import {
  profileIdParamSchema,
  profileQuerySchema,
  updateProfileSchema,
} from "./schema";
import { getOwnProfile, getPublicProfile, updateOwnProfile } from "./service";

/**
 * profile API — mounted at `/api/profile`.
 * `GET /:id` is public and PII-free; `/me` is the signed-in user's own editable profile.
 * `/me` is registered first so "me" is never read as an id.
 */
export const profileRouter = new Hono<{ Variables: { locale: string } }>()
  .get("/me", requireUser, async (c) =>
    c.json(await getOwnProfile(c.var.user.id)),
  )
  .patch(
    "/me",
    requireUser,
    requireVerified,
    validate("json", updateProfileSchema),
    async (c) =>
      c.json(await updateOwnProfile(c.var.user.id, c.req.valid("json"))),
  )
  .get(
    "/:id",
    validate("param", profileIdParamSchema),
    validate("query", profileQuerySchema),
    async (c) => {
      const { locale, page } = c.req.valid("query");

      c.header("Cache-Control", "no-store");
      return c.json(
        await getPublicProfile(
          c.req.valid("param").id,
          locale ?? c.var.locale ?? "ar",
          page,
        ),
      );
    },
  );
