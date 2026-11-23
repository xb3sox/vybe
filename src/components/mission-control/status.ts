/**
 * Mission Control status style map — one consistent vocabulary for status
 * colors across the widget and the panel, light+dark via theme tokens
 * (C-L5: no raw palette colors; the --success/--warning/--destructive tokens
 * already resolve to the emerald/amber/red pairs the plan calls for).
 *
 * Color is never the only signal: every map here carries a text label that is
 * rendered next to the color. Icons are lucide only (C-X5).
 */
import { CircleCheck, CircleDashed, CircleDot, type LucideIcon } from "lucide-react";

import type {
  ApprovalStatus,
  BlockerCriticality,
  GateStatus,
  MilestoneStatus,
  OverallStatus,
  TaskStatus,
} from "@/lib/mission-control/schema";

/** overall project status chip (widget pill + panel header) */
export const OVERALL_UI: Record<OverallStatus, { label: string; short: string; chip: string }> = {
  IN_DEVELOPMENT: {
    label: "In development",
    short: "IN DEV",
    chip: "border-primary/30 bg-primary/10 text-primary",
  },
  BLOCKED: {
    label: "Blocked",
    short: "BLOCKED",
    chip: "border-destructive/50 bg-destructive/10 text-destructive",
  },
  READY_PENDING_APPROVAL: {
    label: "Ready, pending approval",
    short: "PENDING",
    chip: "border-warning/50 bg-warning/10 text-warning",
  },
  PRODUCTION_READY: {
    label: "Production ready",
    short: "READY",
    chip: "border-success/40 bg-success/10 text-success",
  },
};

/** milestone status: dot color + status label text */
export const MILESTONE_UI: Record<MilestoneStatus, { label: string; dot: string; text: string }> = {
  VERIFIED: { label: "verified", dot: "bg-success", text: "text-success" },
  IMPLEMENTED_UNVERIFIED: { label: "implemented, unverified", dot: "bg-warning", text: "text-warning" },
  IN_PROGRESS: { label: "in progress", dot: "bg-primary", text: "text-primary" },
  BLOCKED: { label: "blocked", dot: "bg-destructive", text: "text-destructive" },
  NOT_STARTED: { label: "not started", dot: "bg-muted-foreground/40", text: "text-muted-foreground" },
  UNKNOWN: { label: "unknown", dot: "bg-muted-foreground/40", text: "text-muted-foreground" },
  NOT_APPLICABLE: {
    label: "not applicable",
    dot: "border border-dashed border-muted-foreground/60",
    text: "text-muted-foreground/60",
  },
};

/**
 * Effective display for a milestone. A VERIFIED milestone whose evidence
 * carries no FRESH record renders as amber "verified, evidence stale" —
 * verified-without-fresh-evidence never reads as passed, and UNKNOWN keeps
 * its muted treatment (never passed either).
 */
export function milestoneDisplay(
  status: MilestoneStatus,
  hasFreshEvidence: boolean
): { label: string; dot: string; text: string } {
  if (status === "VERIFIED" && !hasFreshEvidence) {
    return { label: "verified, evidence stale", dot: "bg-warning", text: "text-warning" };
  }
  return MILESTONE_UI[status];
}

/** per-task status inside an expanded milestone row */
export const TASK_UI: Record<TaskStatus, { label: string; text: string; icon: LucideIcon }> = {
  DONE: { label: "done", text: "text-success", icon: CircleCheck },
  IN_PROGRESS: { label: "in progress", text: "text-primary", icon: CircleDot },
  NOT_STARTED: { label: "not started", text: "text-muted-foreground", icon: CircleDashed },
};

/** release-gate status chip */
export const GATE_UI: Record<GateStatus, { label: string; chip: string }> = {
  PASS: { label: "PASS", chip: "border-success/40 bg-success/10 text-success" },
  FAIL: { label: "FAIL", chip: "border-destructive/50 bg-destructive/10 text-destructive" },
  UNVERIFIED: { label: "UNVERIFIED", chip: "border-warning/50 bg-warning/10 text-warning" },
  NOT_APPLICABLE: { label: "N/A", chip: "border-dashed border-border text-muted-foreground/60" },
};

/** blocker criticality badge (CRITICAL/HIGH destructive, MEDIUM amber, LOW muted) */
export const CRITICALITY_UI: Record<BlockerCriticality, { chip: string }> = {
  CRITICAL: { chip: "border-destructive bg-destructive text-white" },
  HIGH: { chip: "border-destructive/50 bg-destructive/10 text-destructive" },
  MEDIUM: { chip: "border-warning/50 bg-warning/10 text-warning" },
  LOW: { chip: "border-border bg-muted/50 text-muted-foreground" },
};

/** human release approval badge */
export const APPROVAL_UI: Record<ApprovalStatus, { label: string; chip: string }> = {
  REQUIRED: { label: "Approval required", chip: "border-warning/50 bg-warning/10 text-warning" },
  GRANTED: { label: "Approval granted", chip: "border-success/40 bg-success/10 text-success" },
  DECLINED: { label: "Approval declined", chip: "border-destructive/50 bg-destructive/10 text-destructive" },
};

/** verification-evidence freshness badge */
export const FRESHNESS_UI: Record<"FRESH" | "STALE", { label: string; chip: string }> = {
  FRESH: { label: "FRESH", chip: "border-success/40 bg-success/10 text-success" },
  STALE: { label: "STALE", chip: "border-warning/50 bg-warning/10 text-warning" },
};

/** 2px dimension bar fill colors (token palette, one distinct hue per dimension) */
export const DIMENSION_BARS = {
  delivery: "bg-primary",
  verification: "bg-success",
  productionReadiness: "bg-warning",
  evidenceConfidence: "bg-biz",
} as const;
