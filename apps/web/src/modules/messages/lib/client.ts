import { isAPIError } from "@workspace/api/utils";

import { api } from "~/lib/api/client";

import type { MessagesPage, ThreadData, ThreadsData } from "./server";
import type { MessageReportReason } from "@workspace/api/lib/messages";

/** A request that failed: the translated text from the API and whether trying again can help. */
export class MessagesRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }

  /** The server refused this exact request, so sending it again will not change the answer. */
  get final() {
    return this.status >= 400 && this.status < 500 && this.status !== 429;
  }
}

/** Reads the JSON body, or throws the API's own (already translated) error. */
const unwrap = async <T>(response: Response): Promise<T> => {
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    throw new MessagesRequestError(
      isAPIError(data) ? data.message : "",
      response.status,
    );
  }

  return data as T;
};

export const messagesKeys = {
  all: ["messages"] as const,
  /** Scoped to the signed-in account, so another account in the same tab never sees these. */
  threads: ["messages", "threads"] as const,
  threadsFor: (userId: string) => ["messages", "threads", userId] as const,
  unread: ["messages", "unread"] as const,
};

export const fetchThreads = async (before?: string) =>
  unwrap<ThreadsData>(
    await api.messages.$get({ query: before ? { before } : {} }),
  );

export const fetchUnread = async () =>
  unwrap<{ threads: number }>(await api.messages["unread-count"].$get());

export const fetchThread = async (id: string) =>
  unwrap<ThreadData>(await api.messages[":id"].$get({ param: { id } }));

export const fetchMessages = async (
  id: string,
  query: { since?: string; before?: string; limit?: string } = {},
) =>
  unwrap<MessagesPage>(
    await api.messages[":id"].messages.$get({ param: { id }, query }),
  );

export const postMessage = async (
  id: string,
  json: { body: string; clientId: string },
) =>
  unwrap<{
    message: MessagesPage["items"][number];
    duplicate: boolean;
  }>(await api.messages[":id"].messages.$post({ param: { id }, json }));

export const postRead = async (id: string, upTo: string) =>
  unwrap<{ ok: true }>(
    await api.messages[":id"].read.$post({ param: { id }, json: { upTo } }),
  );

export const startThread = async (
  json: { experienceId: string } | { bookingId: string },
) =>
  unwrap<{ id: string; created: boolean }>(await api.messages.$post({ json }));

export const blockUser = async (userId: string) =>
  unwrap<{ blocked: true }>(
    await api.messages.blocks[":userId"].$put({ param: { userId } }),
  );

export const unblockUser = async (userId: string) =>
  unwrap<{ blocked: false }>(
    await api.messages.blocks[":userId"].$delete({ param: { userId } }),
  );

export const reportMessage = async (
  messageId: string,
  json: { reason: MessageReportReason; note?: string },
) =>
  unwrap<{ id: string }>(
    await api.messages["message-reports"][":messageId"].$post({
      param: { messageId },
      json,
    }),
  );
