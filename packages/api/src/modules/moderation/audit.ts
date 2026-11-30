import { getClientIp } from "@workspace/auth/client-ip";
import { adminAuditLog, notification } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import type { User } from "@workspace/auth";
import type { Session } from "@workspace/auth/server";
import type { NotificationType } from "@workspace/shared/constants";
import type { Context } from "hono";

/** The admin performing a mutation (snapshot: the trail outlives the account). */
export interface AuditActor {
  readonly id: string;
  readonly name: string;
  readonly ipAddress?: string | null;
}

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface ModerationEnv {
  /* Set by `requireUser`; `session` feeds the admin session-age checks. */
  Variables: { user: User; session: Session["session"] };
}

export const getActor = (c: Context<ModerationEnv>): AuditActor => ({
  id: c.var.user.id,
  name: c.var.user.name,
  /* Only the TRUST_PROXY header: a client-sent X-Forwarded-For must not forge the trail. */
  ipAddress: getClientIp(c.req.raw.headers),
});

/** One `admin_audit_log` row. Always call it inside the mutation's transaction. */
export const writeAudit = (
  tx: Tx,
  actor: AuditActor,
  entry: {
    action: string;
    targetType: string;
    targetId: string;
    metadata?: Record<string, unknown>;
  },
) =>
  tx.insert(adminAuditLog).values({
    actorId: actor.id,
    actorName: actor.name,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    metadata: entry.metadata ?? {},
    ipAddress: actor.ipAddress ?? null,
  });

/**
 * In-app notification, in the same transaction as the decision.
 * Copy is not stored: the client renders `data.event` + titles per locale.
 */
export const notifyUser = (
  tx: Tx,
  entry: {
    userId: string;
    type: NotificationType;
    data: Record<string, unknown>;
    link?: string;
  },
) =>
  tx.insert(notification).values({
    userId: entry.userId,
    type: entry.type,
    data: entry.data,
    link: entry.link ?? null,
  });

const fail = (status: HttpStatusCode, code: string) =>
  new HttpException(status, { code });

export const notFound = () => fail(HttpStatusCode.NOT_FOUND, "error.notFound");

/** Someone else decided first (stale version or status): 409. */
export const conflict = () =>
  fail(HttpStatusCode.CONFLICT, "moderation:error.conflict");

/** The listing cannot go live: its host is suspended, deleted or no longer a host. */
export const hostInactive = () =>
  fail(HttpStatusCode.CONFLICT, "moderation:error.hostInactive");

/** The payout is claimed by another operator (or by nobody): only the claimer settles it. */
export const notClaimer = () =>
  fail(HttpStatusCode.CONFLICT, "moderation:error.notClaimer");

/** That bank transfer reference already settled another payout. */
export const referenceUsed = () =>
  fail(HttpStatusCode.CONFLICT, "moderation:error.referenceUsed");

export const invalid = (code: string) =>
  fail(HttpStatusCode.BAD_REQUEST, `moderation:error.${code}`);

export const forbidden = (code: string) =>
  fail(HttpStatusCode.FORBIDDEN, `moderation:error.${code}`);

/** Escapes `%`, `_` and `\` so a search term is matched literally by `ILIKE`. */
export const escapeLike = (value: string) =>
  value.replaceAll(/[%_\\]/g, String.raw`\$&`);
