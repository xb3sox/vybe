"use client";

import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/client";

import type { ReportAction } from "./labels";
import type { UserRole } from "@workspace/shared/constants";

/** Client-side admin mutations. Every one is audited by the API in the same transaction. */
const m = api.moderation;

export const listingActions = {
  approve: (id: string, version: number) =>
    handle(m.listings[":id"].approve.$post)({
      param: { id },
      json: { version },
    }),
  reject: (id: string, version: number, reason: string) =>
    handle(m.listings[":id"].reject.$post)({
      param: { id },
      json: { version, reason },
    }),
  suspend: (id: string, version: number, reason: string) =>
    handle(m.listings[":id"].suspend.$post)({
      param: { id },
      json: { version, reason },
    }),
  restore: (id: string, version: number) =>
    handle(m.listings[":id"].restore.$post)({
      param: { id },
      json: { version },
    }),
  setFeatured: (id: string, version: number, featured: boolean) =>
    handle(m.listings[":id"].featured.$post)({
      param: { id },
      json: { version, featured },
    }),
};

export const userActions = {
  /* Suspension stays on the audited kit routes. */
  suspend: (id: string, reason: string) =>
    handle(api.admin.users[":id"].ban.$post)({
      param: { id },
      json: { banReason: reason },
    }),
  restore: (id: string) =>
    handle(api.admin.users[":id"].unban.$post)({ param: { id } }),
  setRole: (id: string, role: UserRole, confirmAdmin: boolean) =>
    handle(m.users[":id"].role.$post)({
      param: { id },
      json: { role, confirmAdmin },
    }),
  /* Admin-only "verified host" mark (active hosts; needs a recent admin sign-in). */
  setHostVerified: (id: string, verified: boolean, reason: string) =>
    handle(m.users[":id"]["host-verification"].$post)({
      param: { id },
      json: { verified, reason },
    }),
  revokeSessions: (id: string, reason: string) =>
    handle(m.users[":id"]["revoke-sessions"].$post)({
      param: { id },
      json: { reason },
    }),
  /* PDPL deletion on request: tombstone, audited, needs a recent admin sign-in. */
  delete: (id: string, reason: string) =>
    handle(m.users[":id"].delete.$post)({
      param: { id },
      json: { reason },
    }),
};

export const reportActions = {
  resolve: (id: string, action: ReportAction, reason: string) =>
    handle(m.reports[":id"].resolve.$post)({
      param: { id },
      json: { action, reason },
    }),
};

export const contentActions = {
  hide: (kind: "post" | "review", id: string, reason: string) =>
    handle(m.content[":kind"][":id"].hide.$post)({
      param: { kind, id },
      json: { reason },
    }),
  restore: (kind: "post" | "review", id: string, reason: string) =>
    handle(m.content[":kind"][":id"].restore.$post)({
      param: { kind, id },
      json: { reason },
    }),
};

export const payoutActions = {
  claim: (id: string) =>
    handle(m.payouts[":id"].claim.$post)({ param: { id } }),
  release: (id: string) =>
    handle(m.payouts[":id"].release.$post)({ param: { id } }),
  reveal: (id: string) =>
    handle(m.payouts[":id"].reveal.$post)({ param: { id } }),
  approve: (id: string, reference: string, note?: string) =>
    handle(m.payouts[":id"].approve.$post)({
      param: { id },
      json: { reference, note },
    }),
  reject: (id: string, reason: string) =>
    handle(m.payouts[":id"].reject.$post)({
      param: { id },
      json: { reason },
    }),
};

/* Operations: re-check reads the provider; resolve only takes the item off the list. */
export const opsActions = {
  recheckRefund: (id: string) =>
    handle(m.ops.refunds[":id"].recheck.$post)({ param: { id } }),
  resolveRefund: (id: string, note: string) =>
    handle(m.ops.refunds[":id"].resolve.$post)({
      param: { id },
      json: { note },
    }),
  recheckCharge: (id: string) =>
    handle(m.ops.charges[":id"].recheck.$post)({ param: { id } }),
  resolveCharge: (id: string, note: string) =>
    handle(m.ops.charges[":id"].resolve.$post)({
      param: { id },
      json: { note },
    }),
  retryEmail: (id: string) =>
    handle(m.ops.emails[":id"].retry.$post)({ param: { id } }),
};
