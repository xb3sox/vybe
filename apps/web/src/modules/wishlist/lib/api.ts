import { mutationOptions, queryOptions } from "@tanstack/react-query";

import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/client";

const KEY = "wishlist";

export const wishlistIdsKey = [KEY, "ids"] as const;

/** Ids of the signed-in user's saved listings; every heart on the page reads this one query. */
export const wishlistIdsQuery = queryOptions({
  queryKey: wishlistIdsKey,
  queryFn: () => handle(api.wishlist.ids.$get)(),
  staleTime: 60_000,
});

export const wishlistMutations = {
  set: mutationOptions({
    mutationKey: [KEY, "set"],
    mutationFn: (input: { experienceId: string; saved: boolean }) =>
      input.saved
        ? handle(api.wishlist[":experienceId"].$put)({
            param: { experienceId: input.experienceId },
          })
        : handle(api.wishlist[":experienceId"].$delete)({
            param: { experienceId: input.experienceId },
          }),
  }),
};
