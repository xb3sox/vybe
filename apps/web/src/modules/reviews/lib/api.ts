import { mutationOptions } from "@tanstack/react-query";

import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/client";

const KEY = "reviews";

/** Errors arrive translated from the API and are toasted globally. */
export const reviewMutations = {
  create: mutationOptions({
    mutationKey: [KEY, "create"],
    mutationFn: (json: {
      bookingId: string;
      rating: number;
      comment: string;
    }) => handle(api.reviews.$post)({ json }),
  }),
  edit: mutationOptions({
    mutationKey: [KEY, "edit"],
    mutationFn: (input: { id: string; rating: number; comment: string }) =>
      handle(api.reviews[":id"].$patch)({
        param: { id: input.id },
        json: { rating: input.rating, comment: input.comment },
      }),
  }),
  reply: mutationOptions({
    mutationKey: [KEY, "reply"],
    mutationFn: (input: { id: string; reply: string }) =>
      handle(api.reviews[":id"].reply.$post)({
        param: { id: input.id },
        json: { reply: input.reply },
      }),
  }),
};
