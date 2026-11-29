import { Hono } from "hono";

import { requireUser, requireVerified, validate } from "../../middleware";
import {
  blockUser,
  listBlocks,
  reportMessage,
  unblockUser,
} from "./moderation";
import {
  listMessagesQuerySchema,
  listThreadsQuerySchema,
  markReadSchema,
  reportMessageSchema,
  sendMessageSchema,
  startThreadSchema,
} from "./schema";
import { listMessages, sendMessage } from "./send";
import {
  getThread,
  listThreads,
  markRead,
  startThread,
  unreadCount,
} from "./threads";

/**
 * messages API — mounted at `/api/messages`. No sockets: clients poll these routes, and every
 * request passes `requireUser` (a fresh database read), so a logout, suspension or block takes
 * effect on the very next request. Reads: requireUser. Writes add requireVerified.
 * Someone else's thread or message is a 404, so ids cannot be probed.
 */
export const messagesRouter = new Hono()
  .get("/", requireUser, validate("query", listThreadsQuerySchema), async (c) =>
    c.json(await listThreads(c.var.user.id, c.req.valid("query").before)),
  )
  .post(
    "/",
    requireUser,
    requireVerified,
    validate("json", startThreadSchema),
    async (c) => {
      const result = await startThread(c.var.user.id, c.req.valid("json"));
      return c.json(result, result.created ? 201 : 200);
    },
  )
  .get("/unread-count", requireUser, async (c) =>
    c.json(await unreadCount(c.var.user.id)),
  )
  .get("/blocks", requireUser, async (c) =>
    c.json(await listBlocks(c.var.user.id)),
  )
  .put("/blocks/:userId", requireUser, requireVerified, async (c) =>
    c.json(await blockUser(c.var.user.id, c.req.param("userId"))),
  )
  .delete("/blocks/:userId", requireUser, requireVerified, async (c) =>
    c.json(await unblockUser(c.var.user.id, c.req.param("userId"))),
  )
  .post(
    "/message-reports/:messageId",
    requireUser,
    requireVerified,
    validate("json", reportMessageSchema),
    async (c) =>
      c.json(
        await reportMessage(
          c.var.user.id,
          c.req.param("messageId"),
          c.req.valid("json"),
        ),
        201,
      ),
  )
  .get("/:id", requireUser, async (c) =>
    c.json(await getThread(c.var.user.id, c.req.param("id"))),
  )
  .get(
    "/:id/messages",
    requireUser,
    validate("query", listMessagesQuerySchema),
    async (c) =>
      c.json(
        await listMessages(
          c.var.user.id,
          c.req.param("id"),
          c.req.valid("query"),
        ),
      ),
  )
  .post(
    "/:id/messages",
    requireUser,
    requireVerified,
    validate("json", sendMessageSchema),
    async (c) => {
      const result = await sendMessage({
        me: c.var.user.id,
        threadId: c.req.param("id"),
        input: c.req.valid("json"),
      });
      return c.json(result, result.duplicate ? 200 : 201);
    },
  )
  .post(
    "/:id/read",
    requireUser,
    requireVerified,
    validate("json", markReadSchema),
    async (c) =>
      c.json(
        await markRead(
          c.var.user.id,
          c.req.param("id"),
          c.req.valid("json").upTo,
        ),
      ),
  );
