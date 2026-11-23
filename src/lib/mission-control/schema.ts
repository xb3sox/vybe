import { z } from "zod";

/**
 * Mission Control state contract (docs/archive/rounds/R18.md
 * "State contract" — single source of truth, mirrored here in zod).
 *
 * Every read of project-state/state.json goes through StateSchema (fail-closed:
 * unknown enum values, wrong types, or a wrong `version` literal refuse to
 * parse). Objects are z.strictObject so a typo'd/renamed key can never be
 * silently stripped — the state file is the audit trail and must round-trip
 * exactly. Mutations only happen through scripts/mc.ts; the API route and the
 * UI are read-only.
 */

// ---------- enums (unknown values are rejected) ----------
export const OverallStatusSchema = z.enum([
  "IN_DEVELOPMENT",
  "BLOCKED",
  "READY_PENDING_APPROVAL",
  "PRODUCTION_READY",
]);
export const ApprovalStatusSchema = z.enum(["REQUIRED", "GRANTED", "DECLINED"]);
export const TaskStatusSchema = z.enum(["DONE", "IN_PROGRESS", "NOT_STARTED"]);
export const MilestoneStatusSchema = z.enum([
  "VERIFIED",
  "IMPLEMENTED_UNVERIFIED",
  "IN_PROGRESS",
  "BLOCKED",
  "NOT_STARTED",
  "UNKNOWN",
  "NOT_APPLICABLE",
]);
export const VerificationResultSchema = z.enum(["PASS", "FAIL", "UNVERIFIED"]);
/** which repo gate produced a record — drives reconcile's regression re-open scope */
export const GateNameSchema = z.enum(["verify", "test"]);
export const BlockerCriticalitySchema = z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"]);
export const BlockerStatusSchema = z.enum(["OPEN", "RESOLVED"]);
export const GateStatusSchema = z.enum(["PASS", "FAIL", "UNVERIFIED", "NOT_APPLICABLE"]);
export const HistoryTypeSchema = z.enum([
  "SEED",
  "STATUS_CHANGE",
  "VERIFICATION",
  "BLOCKER",
  "GATE",
  "RECONCILE",
  "APPROVAL",
  "ERRATUM", // [R33] corrections of record, append-only (never rewrites)
]);

// ---------- objects ----------
export const ProductSchema = z.strictObject({
  name: z.string(),
  tagline: z.string(),
  currentPhase: z.string(),
});

export const OverallSchema = z.strictObject({
  status: OverallStatusSchema,
  humanReleaseApproval: ApprovalStatusSchema,
  updatedAt: z.string(),
  updatedBy: z.string(),
});

export const ActivitySchema = z.strictObject({
  text: z.string(),
  since: z.string(),
});

export const AreaSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  description: z.string(),
});

export const TaskSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  status: TaskStatusSchema,
});

export const MilestoneSchema = z.strictObject({
  id: z.string(),
  areaId: z.string(),
  title: z.string(),
  objective: z.string(),
  acceptanceCriteria: z.array(z.string()),
  tasks: z.array(TaskSchema),
  dependencies: z.array(z.string()),
  owner: z.string(),
  order: z.number(),
  status: MilestoneStatusSchema,
  evidence: z.array(z.string()),
  remainingWork: z.string(),
});

export const VerificationRecordSchema = z.strictObject({
  id: z.string(),
  checkedWhat: z.string(),
  result: VerificationResultSchema,
  timestamp: z.string(),
  commit: z.string(),
  environment: z.string(),
  evidenceRef: z.string(),
  /** set when the record was produced by a repo gate — reconcile re-open scope */
  gate: GateNameSchema.optional(),
});

export const BlockerSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  criticality: BlockerCriticalitySchema,
  businessImpact: z.string(),
  dependencies: z.array(z.string()),
  owner: z.string(),
  recommendedResolution: z.string(),
  blocksProduction: z.boolean(),
  status: BlockerStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  source: z.string(),
});

export const ReleaseGateSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  mandatory: z.boolean(),
  status: GateStatusSchema,
  evidence: z.string(),
  checkedAt: z.string(),
  commit: z.string(),
});

export const HistoryEntrySchema = z.strictObject({
  id: z.string(),
  ts: z.string(),
  actor: z.string(),
  type: HistoryTypeSchema,
  ref: z.string(),
  from: z.string().optional(),
  to: z.string().optional(),
  note: z.string(),
});

export const StateSchema = z.strictObject({
  version: z.literal(1),
  product: ProductSchema,
  overall: OverallSchema,
  activity: ActivitySchema,
  areas: z.array(AreaSchema),
  milestones: z.array(MilestoneSchema),
  verification: z.array(VerificationRecordSchema),
  blockers: z.array(BlockerSchema),
  releaseGates: z.array(ReleaseGateSchema),
  history: z.array(HistoryEntrySchema),
});

// ---------- inferred persisted types ----------
export type OverallStatus = z.infer<typeof OverallStatusSchema>;
export type ApprovalStatus = z.infer<typeof ApprovalStatusSchema>;
export type TaskStatus = z.infer<typeof TaskStatusSchema>;
export type MilestoneStatus = z.infer<typeof MilestoneStatusSchema>;
export type VerificationResult = z.infer<typeof VerificationResultSchema>;
export type GateName = z.infer<typeof GateNameSchema>;
export type BlockerCriticality = z.infer<typeof BlockerCriticalitySchema>;
export type BlockerStatus = z.infer<typeof BlockerStatusSchema>;
export type GateStatus = z.infer<typeof GateStatusSchema>;
export type HistoryType = z.infer<typeof HistoryTypeSchema>;
export type Product = z.infer<typeof ProductSchema>;
export type Overall = z.infer<typeof OverallSchema>;
export type Activity = z.infer<typeof ActivitySchema>;
export type ProjectArea = z.infer<typeof AreaSchema>;
export type MilestoneTask = z.infer<typeof TaskSchema>;
export type Milestone = z.infer<typeof MilestoneSchema>;
export type VerificationRecord = z.infer<typeof VerificationRecordSchema>;
export type Blocker = z.infer<typeof BlockerSchema>;
export type ReleaseGate = z.infer<typeof ReleaseGateSchema>;
export type HistoryEntry = z.infer<typeof HistoryEntrySchema>;
export type State = z.infer<typeof StateSchema>;

// ---------- computed types (derived, never persisted) ----------
/** one dimension: passed/total counts over the relevant population + ratio 0..1 */
export type Dimension = { passed: number; total: number; ratio: number };

export type StatusBreakdown = Record<MilestoneStatus, number>;

export type Dimensions = {
  /** (VERIFIED + IMPLEMENTED_UNVERIFIED) / (total - NOT_APPLICABLE) */
  delivery: Dimension;
  /** VERIFIED milestones with >= 1 FRESH record / (total - NOT_APPLICABLE) */
  verification: Dimension;
  /** mandatory gates PASS / mandatory total */
  productionReadiness: Dimension;
  /** FRESH records / total records (0 when there are no records) */
  evidenceConfidence: Dimension;
  statusBreakdown: StatusBreakdown;
};

export type Readiness = {
  /** true ONLY when every mandatory gate is PASS and approval is GRANTED */
  ready: boolean;
  /** mandatory gate ids whose status is not PASS */
  unmetGateIds: string[];
};

export type NextAction = { text: string; reason: string; ref?: string };

export type Computed = {
  dimensions: Dimensions;
  blockersRanked: Blocker[];
  nextAction: NextAction;
  readiness: Readiness;
  head: string;
};

/** all seven milestone statuses, fixed order for tallying and UI chips */
export const MILESTONE_STATUSES: MilestoneStatus[] = [
  "VERIFIED",
  "IMPLEMENTED_UNVERIFIED",
  "IN_PROGRESS",
  "BLOCKED",
  "NOT_STARTED",
  "UNKNOWN",
  "NOT_APPLICABLE",
];
