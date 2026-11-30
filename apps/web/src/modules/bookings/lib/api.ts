import { mutationOptions } from "@tanstack/react-query";

import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/client";

import type { RestrictedAudience } from "@workspace/api/lib/experiences";

const KEY = "bookings";

/** Client mutations. Errors arrive translated from the API and are toasted globally. */
export const bookingsMutations = {
  checkout: mutationOptions({
    mutationKey: [KEY, "checkout"],
    mutationFn: (json: {
      slotId: string;
      guests: number;
      idempotencyKey: string;
      /** The total shown on the Pay button: the server refuses to charge anything else. */
      expectedTotalHalalas: number;
      currency: string;
      /** Women/men-only restrictions the guest confirmed; the API checks them against the listing. */
      acknowledgedAudience?: RestrictedAudience[];
    }) => handle(api.bookings.checkout.$post)({ json }),
  }),
  cancel: mutationOptions({
    mutationKey: [KEY, "cancel"],
    mutationFn: (input: { id: string; reason?: string }) =>
      handle(api.bookings[":id"].cancel.$post)({
        param: { id: input.id },
        json: { reason: input.reason || undefined },
      }),
  }),
  amend: mutationOptions({
    mutationKey: [KEY, "amend"],
    mutationFn: (input: { id: string; guests: number; version: number }) =>
      handle(api.bookings[":id"].amend.$post)({
        param: { id: input.id },
        json: { guests: input.guests, version: input.version },
      }),
  }),
  pay: mutationOptions({
    mutationKey: [KEY, "pay"],
    mutationFn: (id: string) =>
      handle(api.bookings[":id"].pay.$post)({ param: { id } }),
  }),
  sync: mutationOptions({
    mutationKey: [KEY, "sync"],
    mutationFn: (id: string) =>
      handle(api.bookings[":id"].sync.$post)({ param: { id } }),
  }),
  fakeSettle: mutationOptions({
    mutationKey: [KEY, "fake-settle"],
    mutationFn: (json: {
      ref: string;
      outcome: "paid" | "failed";
      method: "mada" | "card" | "applepay" | "stcpay";
    }) => handle(api.payments.fake.settle.$post)({ json }),
  }),
};
