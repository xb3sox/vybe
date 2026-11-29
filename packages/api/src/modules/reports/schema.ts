import * as z from "zod";

import { ReportTargetType } from "@workspace/shared/constants";

import { optionalPlainText } from "../../lib/plain-text";

/** One reporter can file this many reports in any rolling 24 hours. */
export const REPORTS_PER_DAY = 10;
export const REPORT_NOTE_MAX = 500;

/** Stored as `report.reason`; the admin queue shows the code, the form shows the words. */
export const ReportReason = {
  SPAM: "SPAM",
  MISLEADING: "MISLEADING",
  UNSAFE: "UNSAFE",
  INAPPROPRIATE: "INAPPROPRIATE",
  HARASSMENT: "HARASSMENT",
  OTHER: "OTHER",
} as const;
export type ReportReason = (typeof ReportReason)[keyof typeof ReportReason];

export const createReportSchema = z.object({
  targetType: z.enum(Object.values(ReportTargetType) as [ReportTargetType]),
  targetId: z.string().min(1).max(64),
  reason: z.enum(Object.values(ReportReason) as [ReportReason]),
  note: optionalPlainText(REPORT_NOTE_MAX),
});

export type CreateReportInput = z.infer<typeof createReportSchema>;
