import { mutationOptions, queryOptions } from "@tanstack/react-query";

import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/client";

const KEY = "wishlist";

export const wishlistIdsKey = (userId: string) => [KEY, userId, "ids"] as const;

/** Ids of the signed-in user's saved listings; every heart on the page reads this one query. */
export const wishlistIdsQuery = (userId: string) =>
  queryOptions({
    queryKey: wishlistIdsKey(userId),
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
