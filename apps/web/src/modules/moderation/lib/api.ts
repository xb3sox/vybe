import { notFound } from "next/navigation";

import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/server";

import type { InferRequestType, InferResponseType } from "hono/client";

/** Server-side reads for the admin pages (the API is the real gate: `requireRole("ADMIN")`). */
const m = api.moderation;

type Query<T extends { query: unknown }> = T["query"];

/** A detail page for something that is gone (or never existed) is a 404, not a crash. */
const orNotFound = async <T>(request: Promise<T>) => {
  try {
    return await request;
  } catch {
    return notFound();
  }
};

export const getOverview = () => handle(m.overview.$get)();

export const getListings = (
  query: Query<InferRequestType<typeof m.listings.$get>>,
) => handle(m.listings.$get)({ query });

export const getListing = (id: string) =>
  orNotFound(handle(m.listings[":id"].$get)({ param: { id } }));

export const getUsers = (query: Query<InferRequestType<typeof m.users.$get>>) =>
  handle(m.users.$get)({ query });

export const getUser = (id: string) =>
  orNotFound(handle(m.users[":id"].$get)({ param: { id } }));

export const getReports = (
  query: Query<InferRequestType<typeof m.reports.$get>>,
) => handle(m.reports.$get)({ query });

export const getReport = (id: string) =>
  orNotFound(handle(m.reports[":id"].$get)({ param: { id } }));

export const getContent = (
  query: Query<InferRequestType<typeof m.content.$get>>,
) => handle(m.content.$get)({ query });

export const getPayouts = (
  query: Query<InferRequestType<typeof m.payouts.$get>>,
) => handle(m.payouts.$get)({ query });

export const getAudit = (query: Query<InferRequestType<typeof m.audit.$get>>) =>
  handle(m.audit.$get)({ query });

/* Operations: money needing review, job runs, email outbox. */
const ops = m.ops;

export const getOpsSummary = () => handle(ops.summary.$get)();

export const getOpsRefunds = (
  query: Query<InferRequestType<typeof ops.refunds.$get>>,
) => handle(ops.refunds.$get)({ query });

export const getOpsCharges = (
  query: Query<InferRequestType<typeof ops.charges.$get>>,
) => handle(ops.charges.$get)({ query });

export const getOpsJobs = (
  query: Query<InferRequestType<typeof ops.jobs.$get>>,
) => handle(ops.jobs.$get)({ query });

export const getOpsEmails = (
  query: Query<InferRequestType<typeof ops.emails.$get>>,
) => handle(ops.emails.$get)({ query });

export type Overview = InferResponseType<typeof m.overview.$get>;
export type ListingsPage = InferResponseType<typeof m.listings.$get>;
export type ListingDetail = InferResponseType<
  (typeof m.listings)[":id"]["$get"]
>;
export type UsersPage = InferResponseType<typeof m.users.$get>;
export type UserDetail = InferResponseType<(typeof m.users)[":id"]["$get"]>;
export type ReportsPage = InferResponseType<typeof m.reports.$get>;
export type ReportDetail = InferResponseType<(typeof m.reports)[":id"]["$get"]>;
export type ContentPage = InferResponseType<typeof m.content.$get>;
export type PayoutsPage = InferResponseType<typeof m.payouts.$get>;
export type AuditPage = InferResponseType<typeof m.audit.$get>;
export type OpsSummary = InferResponseType<typeof ops.summary.$get>;
export type OpsRefundsPage = InferResponseType<typeof ops.refunds.$get>;
export type OpsChargesPage = InferResponseType<typeof ops.charges.$get>;
export type OpsJobsPage = InferResponseType<typeof ops.jobs.$get>;
export type OpsEmailsPage = InferResponseType<typeof ops.emails.$get>;
