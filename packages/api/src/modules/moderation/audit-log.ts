import { and, count, desc, eq, gte, ilike, lt, or } from "@workspace/db";
import { adminAuditLog } from "@workspace/db/schema";
import { db } from "@workspace/db/server";

import { escapeLike } from "./audit";

import type { auditQuerySchema } from "./schemas";
import type * as z from "zod";

type AuditQuery = z.infer<typeof auditQuerySchema>;

const DAY_MS = 86_400_000;
/** Dates are Riyadh days (UTC+3, no DST): the same zone the table displays. */
const RIYADH = "+03:00";

/** Read-only trail. Filters: actor (id or name), action (prefix), target, date range. */
export const getAuditLog = async ({
  page,
  perPage,
  actor,
  action,
  targetType,
  targetId,
  from,
  to,
}: AuditQuery) => {
  const where = and(
    actor
      ? or(
          eq(adminAuditLog.actorId, actor),
          ilike(adminAuditLog.actorName, `%${escapeLike(actor)}%`),
        )
      : undefined,
    action ? ilike(adminAuditLog.action, `${escapeLike(action)}%`) : undefined,
    targetType ? eq(adminAuditLog.targetType, targetType) : undefined,
    targetId ? eq(adminAuditLog.targetId, targetId) : undefined,
    from
      ? gte(adminAuditLog.createdAt, new Date(`${from}T00:00:00${RIYADH}`))
      : undefined,
    /* `to` is a whole day: include it by stopping at the start of the next one. */
    to
      ? lt(
          adminAuditLog.createdAt,
          new Date(new Date(`${to}T00:00:00${RIYADH}`).getTime() + DAY_MS),
        )
      : undefined,
  );

  const [items, total] = await Promise.all([
    db
      .select({
        id: adminAuditLog.id,
        actorId: adminAuditLog.actorId,
        actorName: adminAuditLog.actorName,
        action: adminAuditLog.action,
        targetType: adminAuditLog.targetType,
        targetId: adminAuditLog.targetId,
        metadata: adminAuditLog.metadata,
        createdAt: adminAuditLog.createdAt,
      })
      .from(adminAuditLog)
      .where(where)
      .orderBy(desc(adminAuditLog.createdAt), desc(adminAuditLog.id))
      .limit(perPage)
      .offset((page - 1) * perPage),
    db.select({ value: count() }).from(adminAuditLog).where(where),
  ]);

  return { items, total: total[0]?.value ?? 0, page, perPage };
};
