import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/server";

export const getWishlist = (page: number, locale: string) =>
  handle(api.wishlist.$get)({
    query: { page: String(page), locale: locale === "en" ? "en" : "ar" },
  });

export type WishlistData = Awaited<ReturnType<typeof getWishlist>>;
