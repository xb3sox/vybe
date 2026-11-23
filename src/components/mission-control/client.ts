/**
 * Mission Control client data access (Task 3-b UI layer).
 *
 * Types are re-exported from the backend schema (src/lib/mission-control/
 * schema.ts) as type-only exports — zod never ships to the browser bundle.
 * Fetching reuses the shared envelope wrapper (src/lib/api.ts), so the
 * { ok, data } contract, timeouts, and error surfacing are handled in one
 * place. Read-only: the UI never writes; the only URL is the relative
 * "/api/mission-control" (C-ARC1 origin gate).
 */
import { api } from "@/lib/api";
import type { Computed, State, VerificationRecord } from "@/lib/mission-control/schema";

export type {
  ApprovalStatus,
  Blocker,
  BlockerCriticality,
  Computed,
  Dimension,
  Dimensions,
  GateStatus,
  HistoryEntry,
  Milestone,
  MilestoneStatus,
  MilestoneTask,
  NextAction,
  OverallStatus,
  ProjectArea,
  Readiness,
  ReleaseGate,
  State,
  StatusBreakdown,
  TaskStatus,
  VerificationRecord,
} from "@/lib/mission-control/schema";

export type MissionControlPayload = { state: State; computed: Computed };

/** GET /api/mission-control — read-only project-state projection */
export function fetchMissionControl(): Promise<MissionControlPayload> {
  return api<MissionControlPayload>("/api/mission-control");
}

// ------------------------------------------------------------------ freshness
// The API payload does not carry per-record freshness, so the UI derives it
// client-side, replicating the backend rule (src/lib/mission-control/state.ts):
// a record is FRESH iff it was verified at the current HEAD commit AND its
// timestamp is within the 14-day evidence window; otherwise STALE.

const FRESH_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export type Freshness = "FRESH" | "STALE";

export function recordFreshness(
  record: VerificationRecord,
  head: string,
  now: number = Date.now()
): Freshness {
  if (record.commit !== head) return "STALE";
  const ts = Date.parse(record.timestamp);
  if (!Number.isFinite(ts)) return "STALE";
  return now - ts <= FRESH_WINDOW_MS ? "FRESH" : "STALE";
}

/** a milestone has fresh evidence iff at least one cited record is FRESH */
export function hasFreshEvidence(
  recordsById: ReadonlyMap<string, VerificationRecord>,
  evidence: readonly string[],
  head: string,
  now: number = Date.now()
): boolean {
  return evidence.some((id) => {
    const rec = recordsById.get(id);
    return rec !== undefined && recordFreshness(rec, head, now) === "FRESH";
  });
}
