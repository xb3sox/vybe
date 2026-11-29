import { cache } from "react";

import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/server";

/** Server reads go through the API (the real gate); null = not found / not yours. */
export const getThreads = cache(() =>
  handle(api.messages.$get, { throwOnError: false })(),
);

export const getThread = (id: string) =>
  handle(api.messages[":id"].$get, { throwOnError: false })({
    param: { id },
  });

export const getFirstMessages = (id: string) =>
  handle(api.messages[":id"].messages.$get, { throwOnError: false })({
    param: { id },
    query: {},
  });

export type ThreadsData = NonNullable<Awaited<ReturnType<typeof getThreads>>>;
export type ThreadItem = ThreadsData["items"][number];
export type ThreadData = NonNullable<Awaited<ReturnType<typeof getThread>>>;
export type MessagesPage = NonNullable<
  Awaited<ReturnType<typeof getFirstMessages>>
>;
