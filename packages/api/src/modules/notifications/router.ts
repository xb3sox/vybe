import { Hono } from "hono";

import { requireUser, validate } from "../../middleware";
import { notificationIdSchema, notificationsQuerySchema } from "./schema";
import {
  countUnread,
  listNotifications,
  markAllRead,
  markRead,
} from "./service";

/**
 * notifications API — mounted at `/api/notifications`.
 * Every route is the caller's own data; another user's id is a 404.
 * Other slices write notifications with `notify(tx, …)` from `./notify`.
 */
export const notificationsRouter = new Hono()
  .use(requireUser)
  .get("/", validate("query", notificationsQuerySchema), async (c) =>
    c.json(await listNotifications(c.var.user.id, c.req.valid("query"))),
  )
  .get("/unread-count", async (c) =>
    c.json({ count: await countUnread(c.var.user.id) }),
  )
  .post("/read-all", async (c) => c.json(await markAllRead(c.var.user.id)))
  .post("/:id/read", validate("param", notificationIdSchema), async (c) =>
    c.json(await markRead(c.var.user.id, c.req.valid("param").id)),
  );
