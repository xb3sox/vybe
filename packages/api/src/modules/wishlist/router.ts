import { Hono } from "hono";

import { requireUser, validate } from "../../middleware";
import { experienceIdParamSchema, wishlistQuerySchema } from "./schema";
import {
  listWishlist,
  listWishlistIds,
  removeExperience,
  saveExperience,
} from "./service";

/**
 * wishlist API — mounted at `/api/wishlist`. Private to the caller.
 * Saving is a private bookmark, not a social write, so a signed-in active
 * account is enough (no verified-email gate). PUT and DELETE are idempotent.
 */
export const wishlistRouter = new Hono<{ Variables: { locale: string } }>()
  .use(requireUser)
  .get("/", validate("query", wishlistQuerySchema), async (c) => {
    const { locale, ...paging } = c.req.valid("query");

    return c.json(
      await listWishlist(c.var.user.id, locale ?? c.var.locale ?? "ar", paging),
    );
  })
  .get("/ids", async (c) =>
    c.json({ ids: await listWishlistIds(c.var.user.id) }),
  )
  .put(
    "/:experienceId",
    validate("param", experienceIdParamSchema),
    async (c) =>
      c.json(
        await saveExperience(c.var.user.id, c.req.valid("param").experienceId),
      ),
  )
  .delete(
    "/:experienceId",
    validate("param", experienceIdParamSchema),
    async (c) =>
      c.json(
        await removeExperience(
          c.var.user.id,
          c.req.valid("param").experienceId,
        ),
      ),
  );
