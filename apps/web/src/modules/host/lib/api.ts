import { mutationOptions } from "@tanstack/react-query";

import { handle, isAPIError } from "@workspace/api/utils";

import { API_PREFIX } from "~/config/paths";
import { api } from "~/lib/api/client";

import type {
  BecomeHostInput,
  CreateSlotsInput,
  ListingFields,
} from "@workspace/api/lib/host";

const KEY = "host";

/** One photo, sent as multipart. The server checks, re-encodes and stores it. */
export const uploadPhoto = async (file: File, fallbackError: string) => {
  const body = new FormData();
  body.set("file", file);
  const response = await fetch(`${API_PREFIX}/uploads`, {
    method: "POST",
    body,
    credentials: "include",
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(isAPIError(data) ? data.message : fallbackError);
  }

  return data as { key: string; width: number; height: number };
};

/** Best effort: a photo that was never saved on a listing is removed right away. */
export const discardPhoto = (key: string) =>
  fetch(`${API_PREFIX}/uploads/${key}`, {
    method: "DELETE",
    credentials: "include",
  }).catch(() => null);

/** Client mutations. Errors arrive translated from the API and are toasted globally. */
export const hostMutations = {
  become: mutationOptions({
    mutationKey: [KEY, "become"],
    mutationFn: (json: BecomeHostInput) =>
      handle(api.host.become.$post)({ json }),
  }),
  createListing: mutationOptions({
    mutationKey: [KEY, "listing", "create"],
    mutationFn: (
      json: Partial<ListingFields> &
        Pick<ListingFields, "titleAr" | "category" | "city">,
    ) => handle(api.host.listings.$post)({ json }),
  }),
  updateListing: mutationOptions({
    mutationKey: [KEY, "listing", "update"],
    mutationFn: (input: {
      id: string;
      version: number;
      fields: Partial<ListingFields>;
    }) =>
      handle(api.host.listings[":id"].$patch)({
        param: { id: input.id },
        json: { ...input.fields, version: input.version },
      }),
  }),
  submitListing: mutationOptions({
    mutationKey: [KEY, "listing", "submit"],
    mutationFn: (input: { id: string; version: number }) =>
      handle(api.host.listings[":id"].submit.$post)({
        param: { id: input.id },
        json: { version: input.version },
      }),
  }),
  pauseListing: mutationOptions({
    mutationKey: [KEY, "listing", "pause"],
    mutationFn: (input: { id: string; version: number; paused: boolean }) =>
      handle(api.host.listings[":id"].pause.$post)({
        param: { id: input.id },
        json: { version: input.version, paused: input.paused },
      }),
  }),
  deleteListing: mutationOptions({
    mutationKey: [KEY, "listing", "delete"],
    mutationFn: (id: string) =>
      handle(api.host.listings[":id"].$delete)({ param: { id } }),
  }),
  createSlots: mutationOptions({
    mutationKey: [KEY, "slots", "create"],
    mutationFn: (json: CreateSlotsInput) =>
      handle(api.host.slots.$post)({ json }),
  }),
  updateSlot: mutationOptions({
    mutationKey: [KEY, "slots", "update"],
    mutationFn: (input: { id: string; capacity: number }) =>
      handle(api.host.slots[":id"].$patch)({
        param: { id: input.id },
        json: { capacity: input.capacity },
      }),
  }),
  updateSlotPrice: mutationOptions({
    mutationKey: [KEY, "slots", "price"],
    mutationFn: (input: { id: string; priceHalalas: number | null }) =>
      handle(api.host.slots[":id"].price.$put)({
        param: { id: input.id },
        json: { priceHalalas: input.priceHalalas },
      }),
  }),
  cancelSlot: mutationOptions({
    mutationKey: [KEY, "slots", "cancel"],
    mutationFn: (input: { id: string; reason: string }) =>
      handle(api.host.slots[":id"].cancel.$post)({
        param: { id: input.id },
        json: { reason: input.reason },
      }),
  }),
  completeBooking: mutationOptions({
    mutationKey: [KEY, "booking", "complete"],
    mutationFn: (id: string) =>
      handle(api.host.bookings[":id"].complete.$post)({ param: { id } }),
  }),
  cancelBooking: mutationOptions({
    mutationKey: [KEY, "booking", "cancel"],
    mutationFn: (input: { id: string; reason: string }) =>
      handle(api.host.bookings[":id"].cancel.$post)({
        param: { id: input.id },
        json: { reason: input.reason },
      }),
  }),
  saveDestination: mutationOptions({
    mutationKey: [KEY, "payout", "destination"],
    mutationFn: (json: { holderName: string; iban: string }) =>
      handle(api.payouts.destination.$put)({ json }),
  }),
  requestPayout: mutationOptions({
    mutationKey: [KEY, "payout", "request"],
    mutationFn: (json: { amountHalalas: number; idempotencyKey: string }) =>
      handle(api.payouts.$post)({ json }),
  }),
};
