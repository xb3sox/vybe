/**
 * Shared setup for the messaging integration tests (real Postgres, own database per test file):
 * the bookings fixtures plus the messages router, and helpers to start threads and send.
 */
import { Hono } from "hono";
import { expect } from "vitest";

import { setupBookingsTest } from "./bookings-fixtures";

import type { SignedInUser } from "./bookings-fixtures";

export interface MessagesFixture {
  guest: SignedInUser;
  host: SignedInUser;
  experienceId: string;
  slotId: string;
  threadId: string;
}

export interface SentMessage {
  message: {
    id: string;
    body: string;
    senderId: string;
    createdAt: string;
    clientId: string | null;
  };
  duplicate: boolean;
}

export const TIMEOUT = 180_000;

export const body = async <T>(response: Response) =>
  (await response.json()) as T;

export const setupMessagesTest = async (suffix: string) => {
  const t = await setupBookingsTest(suffix);
  const { messagesRouter } = await import("../modules/messages/router");
  const { onError } = await import("../utils/on-error");
  const { localize } = await import("../middleware");
  const moderation = await import("../modules/moderation/reports");

  const app = new Hono<{ Variables: { locale: string } }>()
    .basePath("/api")
    .use(localize)
    .route("/messages", messagesRouter)
    .onError(onError);

  /** `path` is relative to `/api/messages`; use `""` for the collection itself. */
  const call = async (
    path: string,
    user: SignedInUser | null,
    init: { method?: string; json?: unknown } = {},
  ): Promise<Response> =>
    await app.request(`/api/messages${path}`, {
      method: init.method ?? (init.json ? "POST" : "GET"),
      headers: {
        ...(user ? { cookie: user.cookie } : {}),
        ...(init.json ? { "content-type": "application/json" } : {}),
      },
      body: init.json ? JSON.stringify(init.json) : undefined,
    });

  let counter = 0;
  const key = () => `client-${Date.now().toString(36)}-${(counter += 1)}`;

  const send = (
    user: SignedInUser,
    threadId: string,
    text: string,
    clientId = key(),
  ) => call(`/${threadId}/messages`, user, { json: { body: text, clientId } });

  const sendOk = async (user: SignedInUser, threadId: string, text: string) => {
    const response = await send(user, threadId, text);
    expect(response.status).toBe(201);
    return (await body<SentMessage>(response)).message;
  };

  /** A guest, a host with an approved listing, and the thread the guest started. */
  const fixture = async (): Promise<MessagesFixture> => {
    const guest = await t.signIn();
    const host = await t.signIn({ role: "HOST" });
    const listing = await t.createListing({ hostId: host.id });
    const started = await call("", guest, {
      json: { experienceId: listing.experienceId },
    });
    expect(started.status).toBe(201);
    const { id } = await body<{ id: string }>(started);

    return {
      guest,
      host,
      experienceId: listing.experienceId,
      slotId: listing.slotId,
      threadId: id,
    };
  };

  const messageCount = async (threadId: string) =>
    (
      await t.db
        .select()
        .from(t.schema.message)
        .where(t.orm.eq(t.schema.message.conversationId, threadId))
    ).length;

  const unreadFor = async (user: SignedInUser) =>
    (
      await body<{ items: { id: string; unread: number }[] }>(
        await call("", user),
      )
    ).items;

  const cleanup = () => t.db.$client.end();

  return {
    ...t,
    moderation,
    call,
    key,
    send,
    sendOk,
    fixture,
    messageCount,
    unreadFor,
    cleanup,
  };
};

export type MessagesTest = Awaited<ReturnType<typeof setupMessagesTest>>;
