import * as z from "zod";

export const WISHLIST_PAGE_SIZE = 24;
/** One guest cannot bookmark more than this many listings. */
export const WISHLIST_MAX = 200;

export const wishlistQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(WISHLIST_PAGE_SIZE),
  locale: z.enum(["ar", "en"]).optional(),
});

export const experienceIdParamSchema = z.object({
  experienceId: z.string().min(1).max(64),
});
