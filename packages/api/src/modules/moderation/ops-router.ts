import { Hono } from "hono";

import { UserRole } from "@workspace/auth";

import {
  requireAdminSecurity,
  requireRole,
  requireUser,
  requireVerified,
  validate,
} from "../../middleware";
import { getActor } from "./audit";
import {
  countOpsEmails,
  listJobRuns,
  listOpsEmails,
  retryEmail,
} from "./ops-outbox";
import {
  countOpsQueue,
  listOpsCharges,
  listOpsRefunds,
  OpsTarget,
  recheckCharge,
  recheckRefund,
  resolveOpsItem,
} from "./ops-queue";
import { emailsQuerySchema, pageSchema, resolveOpsSchema } from "./schemas";

import type { ModerationEnv } from "./audit";

/**
 * Admin Operations API — mounted at `/api/moderation/ops`.
 * Its own full guard chain (it does not rely on where it is mounted):
 * signed in + active → verified → ADMIN → two-factor session under 12 h.
 * Every mutation writes an `admin_audit_log` row.
 */
export const opsRouter = new Hono<ModerationEnv>()
  .use(requireUser)
  .use(requireVerified)
  .use(requireRole(UserRole.ADMIN))
  .use(requireAdminSecurity)
  .get("/summary", async (c) => {
    const [queue, emails] = await Promise.all([
      countOpsQueue(),
      countOpsEmails(),
    ]);
    return c.json({ ...queue, emails });
  })

  /* Refund attempts stuck or in REVIEW */
  .get("/refunds", validate("query", pageSchema), async (c) =>
    c.json(await listOpsRefunds(c.req.valid("query"))),
  )
  .post("/refunds/:id/recheck", async (c) =>
    c.json(await recheckRefund({ id: c.req.param("id"), actor: getActor(c) })),
  )
  .post("/refunds/:id/resolve", validate("json", resolveOpsSchema), async (c) =>
    c.json(
      await resolveOpsItem({
        targetType: OpsTarget.REFUND,
        id: c.req.param("id"),
        note: c.req.valid("json").note,
        actor: getActor(c),
      }),
    ),
  )

  /* Charges in REVIEW */
  .get("/charges", validate("query", pageSchema), async (c) =>
    c.json(await listOpsCharges(c.req.valid("query"))),
  )
  .post("/charges/:id/recheck", async (c) =>
    c.json(await recheckCharge({ id: c.req.param("id"), actor: getActor(c) })),
  )
  .post("/charges/:id/resolve", validate("json", resolveOpsSchema), async (c) =>
    c.json(
      await resolveOpsItem({
        targetType: OpsTarget.CHARGE,
        id: c.req.param("id"),
        note: c.req.valid("json").note,
        actor: getActor(c),
      }),
    ),
  )

  /* Scheduled job runs (read-only) */
  .get("/jobs", validate("query", pageSchema), async (c) =>
    c.json(await listJobRuns(c.req.valid("query"))),
  )

  /* Email outbox */
  .get("/emails", validate("query", emailsQuerySchema), async (c) =>
    c.json(await listOpsEmails(c.req.valid("query"))),
  )
  .post("/emails/:id/retry", async (c) =>
    c.json(await retryEmail({ id: c.req.param("id"), actor: getActor(c) })),
  );
