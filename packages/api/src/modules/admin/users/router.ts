import { Hono } from "hono";

import { validate } from "../../../middleware";
import {
  banUserInputSchema,
  getUserAccountsInputSchema,
  getUsersInputSchema,
  getUserMembershipsInputSchema,
  getUserInvitationsInputSchema,
  getUserSubscriptionsInputSchema,
  getUserOrdersInputSchema,
} from "../../../schema";
import { banUser, deleteAccount, unbanUser } from "./mutations";
import {
  getUsers,
  getUserAccounts,
  getUserMemberships,
  getUserInvitations,
  getUserSubscriptions,
  getUserOrders,
} from "./queries";

import type { User } from "@workspace/auth";
import type { Context } from "hono";

/** Audit snapshot of the signed-in admin (set by `requireUser`). */
const getActor = (c: Context<{ Variables: { user: User } }>) => ({
  id: c.var.user.id,
  name: c.var.user.name,
  ipAddress:
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ??
    c.req.header("x-real-ip") ??
    null,
});

export const usersRouter = new Hono<{ Variables: { user: User } }>()
  .get("/", validate("query", getUsersInputSchema), async (c) =>
    c.json(await getUsers(c.req.valid("query"))),
  )
  .get(
    "/:id/accounts",
    validate("query", getUserAccountsInputSchema),
    async (c) =>
      c.json(
        await getUserAccounts({
          userId: c.req.param("id"),
          ...c.req.valid("query"),
        }),
      ),
  )
  .get(
    "/:id/subscriptions",
    validate("query", getUserSubscriptionsInputSchema),
    async (c) =>
      c.json(
        await getUserSubscriptions({
          userId: c.req.param("id"),
          ...c.req.valid("query"),
        }),
      ),
  )
  .get("/:id/orders", validate("query", getUserOrdersInputSchema), async (c) =>
    c.json(
      await getUserOrders({
        userId: c.req.param("id"),
        ...c.req.valid("query"),
      }),
    ),
  )
  .get(
    "/:id/memberships",
    validate("query", getUserMembershipsInputSchema),
    async (c) =>
      c.json(
        await getUserMemberships({
          userId: c.req.param("id"),
          ...c.req.valid("query"),
        }),
      ),
  )
  .get(
    "/:id/invitations",
    validate("query", getUserInvitationsInputSchema),
    async (c) =>
      c.json(
        await getUserInvitations({
          userId: c.req.param("id"),
          ...c.req.valid("query"),
        }),
      ),
  )
  /* Admin mutations: each writes an `admin_audit_log` row in the same transaction. */
  .post("/:id/ban", validate("json", banUserInputSchema), async (c) =>
    c.json(
      await banUser({
        userId: c.req.param("id"),
        input: c.req.valid("json"),
        actor: getActor(c),
      }),
    ),
  )
  .post("/:id/unban", async (c) =>
    c.json(await unbanUser({ userId: c.req.param("id"), actor: getActor(c) })),
  )
  .delete("/:id/accounts/:accountId", async (c) =>
    c.json(
      await deleteAccount({
        id: c.req.param("accountId"),
        userId: c.req.param("id"),
        actor: getActor(c),
      }),
    ),
  );
