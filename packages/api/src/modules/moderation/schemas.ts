import * as z from "zod";

import {
  enumValues,
  ExperienceStatus,
  PayoutStatus,
  ReportStatus,
  ReportTargetType,
  UserRole,
} from "@workspace/shared/constants";

const reason = z.string().trim().min(3).max(500);

export const pageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(50).default(20),
});

const optionalText = z
  .string()
  .trim()
  .max(120)
  .optional()
  .transform((value) => value || undefined);

/* --- Listings -------------------------------------------------------- */

export const listingsQuerySchema = pageSchema.extend({
  status: z.enum(enumValues(ExperienceStatus)).optional(),
  q: optionalText,
});

/** `version` is the value the admin saw: a stale one means someone else acted first. */
export const listingDecisionSchema = z.object({
  version: z.number().int().min(1),
});

export const listingReasonDecisionSchema = listingDecisionSchema.extend({
  reason,
});

export const listingFeaturedSchema = listingDecisionSchema.extend({
  featured: z.boolean(),
});

/* --- Users ----------------------------------------------------------- */

export const usersQuerySchema = pageSchema.extend({
  q: optionalText,
  role: z.enum(enumValues(UserRole)).optional(),
  suspended: z.enum(["true", "false"]).optional(),
});

export const changeRoleSchema = z.object({
  role: z.enum(enumValues(UserRole)),
  /** Granting ADMIN needs this explicit confirmation. */
  confirmAdmin: z.boolean().optional(),
});

export const revokeSessionsSchema = z.object({ reason });

export const hostVerificationSchema = z.object({
  verified: z.boolean(),
  reason: z.string().trim().min(5).max(500),
});

/* --- Reports --------------------------------------------------------- */

export const ReportAction = {
  DISMISS: "DISMISS",
  REMOVE_CONTENT: "REMOVE_CONTENT",
  WARN: "WARN",
  SUSPEND_USER: "SUSPEND_USER",
} as const;
export type ReportAction = (typeof ReportAction)[keyof typeof ReportAction];

export const reportsQuerySchema = pageSchema.extend({
  status: z.enum(enumValues(ReportStatus)).default(ReportStatus.OPEN),
  targetType: z.enum(enumValues(ReportTargetType)).optional(),
});

export const resolveReportSchema = z.object({
  action: z.enum(enumValues(ReportAction)),
  reason,
});

/* --- Content --------------------------------------------------------- */

export const ContentKind = { POST: "POST", REVIEW: "REVIEW" } as const;
export type ContentKind = (typeof ContentKind)[keyof typeof ContentKind];

export const contentQuerySchema = pageSchema.extend({
  kind: z.enum(enumValues(ContentKind)).default(ContentKind.POST),
  hidden: z.enum(["true", "false"]).optional(),
});

export const contentActionSchema = z.object({ reason });

/* --- Payouts --------------------------------------------------------- */

export const payoutsQuerySchema = pageSchema.extend({
  status: z.enum(enumValues(PayoutStatus)).default(PayoutStatus.PENDING),
});

export const approvePayoutSchema = z.object({
  /** Bank transfer reference the admin sent the money under. */
  reference: z.string().trim().min(3).max(120),
  note: z.string().trim().max(500).optional(),
});

export const rejectPayoutSchema = z.object({ reason });

/* --- Audit ----------------------------------------------------------- */

export const auditQuerySchema = pageSchema.extend({
  actor: optionalText,
  action: optionalText,
  targetType: optionalText,
  targetId: optionalText,
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

export const contentParamSchema = z.object({
  kind: z.enum(["post", "review"]),
  id: z.string().min(1).max(64),
});

/* --- Operations (money needing review, job runs, email outbox) ------- */

export const OpsEmailFilter = {
  FAILED: "FAILED",
  /** Queued or being sent. */
  PENDING: "PENDING",
} as const;
export type OpsEmailFilter =
  (typeof OpsEmailFilter)[keyof typeof OpsEmailFilter];

export const emailsQuerySchema = pageSchema.extend({
  status: z.enum(enumValues(OpsEmailFilter)).default(OpsEmailFilter.FAILED),
});

/** Why an item is considered handled: kept in the audit trail. */
export const resolveOpsSchema = z.object({ note: reason });
