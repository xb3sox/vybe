import { ReportStatus } from "@workspace/shared/constants";

/** Actions an admin can take on a report (mirrors the API). */
export const REPORT_ACTIONS = [
  "DISMISS",
  "REMOVE_CONTENT",
  "WARN",
  "SUSPEND_USER",
] as const;
export type ReportAction = (typeof REPORT_ACTIONS)[number];

/** Report statuses shown as queue tabs. */
export const REPORT_STATUSES = [
  ReportStatus.OPEN,
  ReportStatus.RESOLVED,
  ReportStatus.DISMISSED,
] as const;

/** Which actions make sense for each kind of reported target. */
export const ACTIONS_BY_TARGET: Record<string, readonly ReportAction[]> = {
  EXPERIENCE: ["DISMISS", "REMOVE_CONTENT", "WARN", "SUSPEND_USER"],
  USER: ["DISMISS", "WARN", "SUSPEND_USER"],
  POST: ["DISMISS", "REMOVE_CONTENT", "WARN", "SUSPEND_USER"],
  REVIEW: ["DISMISS", "REMOVE_CONTENT", "WARN", "SUSPEND_USER"],
  COMMUNITY: ["DISMISS", "WARN", "SUSPEND_USER"],
  MESSAGE: ["DISMISS", "WARN", "SUSPEND_USER"],
};
