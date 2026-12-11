import { Hono } from "hono";

import { UserRole } from "@workspace/auth";

import {
  requireAdminSecurity,
  requireRecentSignIn,
  requireRole,
  requireUser,
  validate,
} from "../../middleware";
import { deleteAccountAsAdmin } from "../user/deletion";
import { getActor } from "./audit";
import { getAuditLog } from "./audit-log";
import { getContent, moderateContent } from "./content";
import { setHostVerification } from "./host-verification";
import { setListingFeatured } from "./listing-featured";
import {
  decideListing,
  getListing,
  getListings,
  ListingDecision,
} from "./listings";
import { opsRouter } from "./ops-router";
import { getOverview } from "./overview";
import { revealPayout } from "./payout-reveal";
import {
  approvePayout,
  claimPayout,
  getPayouts,
  rejectPayout,
  releasePayout,
} from "./payouts";
import { getReport, getReports, resolveReport } from "./reports";
import {
  approvePayoutSchema,
  auditQuerySchema,
  changeRoleSchema,
  contentActionSchema,
  contentParamSchema,
  contentQuerySchema,
  ContentKind,
  hostVerificationSchema,
  listingDecisionSchema,
  listingFeaturedSchema,
  listingReasonDecisionSchema,
  listingsQuerySchema,
  payoutsQuerySchema,
  rejectPayoutSchema,
  reportsQuerySchema,
  resolveReportSchema,
  revokeSessionsSchema,
  usersQuerySchema,
} from "./schemas";
import {
  changeUserRole,
  getUserDetail,
  getUsers,
  revokeUserSessions,
} from "./users";

import type { ModerationEnv } from "./audit";

const KIND = {
  post: ContentKind.POST,
  review: ContentKind.REVIEW,
} as const;

/**
 * Admin moderation API — mounted at `/api/moderation`.
 * Guards: `requireUser` (fresh DB read, banned admins denied) -> `requireRole("ADMIN")`.
 * Every mutation writes an `admin_audit_log` row in the same transaction.
 * User suspension stays on the audited `/api/admin/users/:id/{ban,unban}` routes.
 */
export const moderationRouter = new Hono<ModerationEnv>()
  .use(requireUser)
  .use(requireRole(UserRole.ADMIN))
  /* Two-factor enrolled + 12 h admin session (sensitive actions also need a recent sign-in). */
  .use(requireAdminSecurity)
  .get("/overview", async (c) => c.json(await getOverview()))

  /* Listings */
  .get("/listings", validate("query", listingsQuerySchema), async (c) =>
    c.json(await getListings(c.req.valid("query"))),
  )
  .get("/listings/:id", async (c) =>
    c.json(await getListing(c.req.param("id"))),
  )
  .post(
    "/listings/:id/approve",
    validate("json", listingDecisionSchema),
    async (c) =>
      c.json(
        await decideListing({
          id: c.req.param("id"),
          decision: ListingDecision.APPROVE,
          version: c.req.valid("json").version,
          actor: getActor(c),
        }),
      ),
  )
  .post(
    "/listings/:id/reject",
    validate("json", listingReasonDecisionSchema),
    async (c) =>
      c.json(
        await decideListing({
          id: c.req.param("id"),
          decision: ListingDecision.REJECT,
          ...c.req.valid("json"),
          actor: getActor(c),
        }),
      ),
  )
  .post(
    "/listings/:id/suspend",
    validate("json", listingReasonDecisionSchema),
    async (c) =>
      c.json(
        await decideListing({
          id: c.req.param("id"),
          decision: ListingDecision.SUSPEND,
          ...c.req.valid("json"),
          actor: getActor(c),
        }),
      ),
  )
  .post(
    "/listings/:id/restore",
    validate("json", listingDecisionSchema),
    async (c) =>
      c.json(
        await decideListing({
          id: c.req.param("id"),
          decision: ListingDecision.RESTORE,
          version: c.req.valid("json").version,
          actor: getActor(c),
        }),
      ),
  )
  /* Feature / unfeature: approved listings only, version-checked, audited. */
  .post(
    "/listings/:id/featured",
    validate("json", listingFeaturedSchema),
    async (c) =>
      c.json(
        await setListingFeatured({
          id: c.req.param("id"),
          ...c.req.valid("json"),
          actor: getActor(c),
        }),
      ),
  )

  /* Users */
  .get("/users", validate("query", usersQuerySchema), async (c) =>
    c.json(await getUsers(c.req.valid("query"))),
  )
  .get("/users/:id", async (c) =>
    c.json(await getUserDetail(c.req.param("id"))),
  )
  .post(
    "/users/:id/role",
    requireRecentSignIn,
    validate("json", changeRoleSchema),
    async (c) => {
      const { role, confirmAdmin } = c.req.valid("json");

      return c.json(
        await changeUserRole({
          userId: c.req.param("id"),
          role,
          confirmAdmin: confirmAdmin === true,
          actor: getActor(c),
        }),
      );
    },
  )
  /* Admin-only "verified host" mark: active hosts only, idempotent, audited. */
  .post(
    "/users/:id/host-verification",
    requireRecentSignIn,
    validate("json", hostVerificationSchema),
    async (c) =>
      c.json(
        await setHostVerification({
          userId: c.req.param("id"),
          ...c.req.valid("json"),
          actor: getActor(c),
        }),
      ),
  )
  .post(
    "/users/:id/revoke-sessions",
    validate("json", revokeSessionsSchema),
    async (c) =>
      c.json(
        await revokeUserSessions({
          userId: c.req.param("id"),
          reason: c.req.valid("json").reason,
          actor: getActor(c),
        }),
      ),
  )

  /* Tombstone (PDPL deletion on request): audited, needs a recent sign-in. */
  .post(
    "/users/:id/delete",
    requireRecentSignIn,
    validate("json", revokeSessionsSchema),
    async (c) =>
      c.json(
        await deleteAccountAsAdmin({
          userId: c.req.param("id"),
          reason: c.req.valid("json").reason,
          actor: getActor(c),
        }),
      ),
  )

  /* Reports */
  .get("/reports", validate("query", reportsQuerySchema), async (c) =>
    c.json(await getReports(c.req.valid("query"))),
  )
  .get("/reports/:id", async (c) => c.json(await getReport(c.req.param("id"))))
  .post(
    "/reports/:id/resolve",
    validate("json", resolveReportSchema),
    async (c) =>
      c.json(
        await resolveReport({
          id: c.req.param("id"),
          ...c.req.valid("json"),
          actor: getActor(c),
        }),
      ),
  )

  /* Content: community posts + reviews */
  .get("/content", validate("query", contentQuerySchema), async (c) =>
    c.json(await getContent(c.req.valid("query"))),
  )
  .post(
    "/content/:kind/:id/hide",
    validate("param", contentParamSchema),
    validate("json", contentActionSchema),
    async (c) => {
      const { kind, id } = c.req.valid("param");

      return c.json(
        await moderateContent({
          kind: KIND[kind],
          id,
          hidden: true,
          reason: c.req.valid("json").reason,
          actor: getActor(c),
        }),
      );
    },
  )
  .post(
    "/content/:kind/:id/restore",
    validate("param", contentParamSchema),
    validate("json", contentActionSchema),
    async (c) => {
      const { kind, id } = c.req.valid("param");

      return c.json(
        await moderateContent({
          kind: KIND[kind],
          id,
          hidden: false,
          reason: c.req.valid("json").reason,
          actor: getActor(c),
        }),
      );
    },
  )

  /* Payouts */
  .get("/payouts", validate("query", payoutsQuerySchema), async (c) =>
    c.json(await getPayouts(c.req.valid("query"))),
  )
  .post("/payouts/:id/claim", async (c) =>
    c.json(await claimPayout({ id: c.req.param("id"), actor: getActor(c) })),
  )
  .post("/payouts/:id/reveal", requireRecentSignIn, async (c) =>
    c.json(await revealPayout({ id: c.req.param("id"), actor: getActor(c) })),
  )
  .post("/payouts/:id/release", async (c) =>
    c.json(await releasePayout({ id: c.req.param("id"), actor: getActor(c) })),
  )
  .post(
    "/payouts/:id/approve",
    requireRecentSignIn,
    validate("json", approvePayoutSchema),
    async (c) =>
      c.json(
        await approvePayout({
          id: c.req.param("id"),
          ...c.req.valid("json"),
          actor: getActor(c),
        }),
      ),
  )
  .post(
    "/payouts/:id/reject",
    validate("json", rejectPayoutSchema),
    async (c) =>
      c.json(
        await rejectPayout({
          id: c.req.param("id"),
          reason: c.req.valid("json").reason,
          actor: getActor(c),
        }),
      ),
  )

  /* Audit log (read-only) */
  .get("/audit", validate("query", auditQuerySchema), async (c) =>
    c.json(await getAuditLog(c.req.valid("query"))),
  )

  /* Operations: money needing review, job runs, email outbox (own guard chain). */
  .route("/ops", opsRouter);
