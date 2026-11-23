import path from "node:path";
import { spawnSync as nodeSpawnSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { ZodError } from "zod";
import {
  MILESTONE_STATUSES,
  StateSchema,
  type Blocker,
  type BlockerCriticality,
  type Computed,
  type Dimensions,
  type GateName,
  type HistoryEntry,
  type Milestone,
  type NextAction,
  type Readiness,
  type State,
  type VerificationRecord,
} from "./schema";

/**
 * Mission Control state library: validated reads, atomic writes, and the pure
 * computations behind the four dimensions (delivery, verification, production
 * readiness, evidence confidence), blocker ranking, and the next-best action.
 *
 * IO surface (readState / writeStateAtomic / getHead) is kept separate from the
 * pure functions, which take `head` and `now` as parameters — no clock and no
 * git inside the math, so every result is reproducible and testable.
 */

// [R5-E-8 pattern] derive the repo root from this file's location, never cwd —
// plain-Bun callers (mc.ts, tests) resolve via import.meta.dir. Inside a
// Next-compiled server bundle import.meta.dir is undefined, so fall back to
// process.cwd(): the dev/test/prod boot paths all spawn the server with cwd at
// the repo root (and the route contract reads state via process.cwd() anyway).
function repoRoot(): string {
  const meta = import.meta as { dir?: string };
  if (typeof meta.dir === "string" && meta.dir.length > 0) {
    return path.resolve(meta.dir, "..", "..", "..");
  }
  return process.cwd();
}

/** record freshness window: FRESH iff committed at HEAD and <= 14 days old */
const FRESH_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------- persisted IO

/** fail-closed read: missing file, bad JSON, or schema drift all throw */
export function readState(filePath: string): State {
  let raw: string;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch (e) {
    throw new Error(
      `mission-control: cannot read state file ${filePath}: ${(e as Error).message}`
    );
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error(`mission-control: state file ${filePath} is not valid JSON`);
  }
  const parsed = StateSchema.safeParse(json);
  if (!parsed.success) {
    const fmt = (i: ZodError["issues"][number]) =>
      `${i.path.join(".") || "input"}: ${i.message}`;
    const shown = parsed.error.issues.slice(0, 8).map(fmt).join("; ");
    const more =
      parsed.error.issues.length > 8
        ? ` (+${parsed.error.issues.length - 8} more issues)`
        : "";
    throw new Error(
      `mission-control: state file ${filePath} failed schema validation — ${shown}${more}`
    );
  }
  return parsed.data;
}

/** atomic write: tmp file in the same directory, then rename (mkdir -p first) */
export function writeStateAtomic(filePath: string, state: State): void {
  const dir = path.dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  renameSync(tmp, filePath);
}

/** id auto-numbering: H-<max numeric suffix + 1> over existing history ids */
export function appendHistory(
  state: State,
  entry: Omit<HistoryEntry, "id">
): HistoryEntry {
  let max = 0;
  for (const h of state.history) {
    const m = /^H-(\d+)$/.exec(h.id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  const full: HistoryEntry = { ...entry, id: `H-${max + 1}` };
  state.history.push(full);
  return full;
}

// ------------------------------------------------------------------- freshness

export type Freshness = "FRESH" | "STALE";

/** FRESH iff record.commit === head AND (now - timestamp) <= 14 days; else STALE */
export function freshness(
  record: VerificationRecord,
  head: string,
  now: number
): Freshness {
  if (record.commit !== head) return "STALE";
  const ts = Date.parse(record.timestamp);
  if (!Number.isFinite(ts)) return "STALE";
  return now - ts <= FRESH_WINDOW_MS ? "FRESH" : "STALE";
}

// ---------------------------------------------------------------- computations

const ratio = (passed: number, total: number) => (total > 0 ? passed / total : 0);

function tallyStatuses(milestones: State["milestones"]): Dimensions["statusBreakdown"] {
  const tally = Object.fromEntries(
    MILESTONE_STATUSES.map((s) => [s, 0])
  ) as Dimensions["statusBreakdown"];
  for (const m of milestones) tally[m.status] += 1;
  return tally;
}

/**
 * delivery / verification / productionReadiness / evidenceConfidence.
 * UNKNOWN never counts as passed in any numerator; denominators exclude
 * NOT_APPLICABLE milestones (but include UNKNOWN — it is unresolved, not N/A).
 */
export function computeDimensions(state: State, head: string, now: number): Dimensions {
  const statusBreakdown = tallyStatuses(state.milestones);
  const denom = state.milestones.length - statusBreakdown.NOT_APPLICABLE;

  // delivery: implemented = VERIFIED + IMPLEMENTED_UNVERIFIED (UNKNOWN excluded)
  const implemented = statusBreakdown.VERIFIED + statusBreakdown.IMPLEMENTED_UNVERIFIED;

  // verification: VERIFIED milestones with at least one FRESH record in evidence
  const recordById = new Map(state.verification.map((v) => [v.id, v]));
  const verifiedWithFresh = state.milestones.filter((m) => {
    if (m.status !== "VERIFIED") return false;
    return m.evidence.some((id) => {
      const rec = recordById.get(id);
      return rec !== undefined && freshness(rec, head, now) === "FRESH";
    });
  }).length;

  // production readiness: mandatory gates PASS / mandatory total
  const mandatory = state.releaseGates.filter((g) => g.mandatory);
  const mandatoryPass = mandatory.filter((g) => g.status === "PASS").length;

  // evidence confidence: FRESH records / total records
  const freshRecords = state.verification.filter(
    (v) => freshness(v, head, now) === "FRESH"
  ).length;

  return {
    delivery: { passed: implemented, total: denom, ratio: ratio(implemented, denom) },
    verification: {
      passed: verifiedWithFresh,
      total: denom,
      ratio: ratio(verifiedWithFresh, denom),
    },
    productionReadiness: {
      passed: mandatoryPass,
      total: mandatory.length,
      ratio: ratio(mandatoryPass, mandatory.length),
    },
    evidenceConfidence: {
      passed: freshRecords,
      total: state.verification.length,
      ratio: ratio(freshRecords, state.verification.length),
    },
    statusBreakdown,
  };
}

/**
 * Overall production readiness: true ONLY when every mandatory gate is PASS
 * (UNVERIFIED / FAIL / NOT_APPLICABLE all block) AND humanReleaseApproval is
 * GRANTED. unmetGateIds lists the mandatory gates that are not PASS.
 */
export function computeReadiness(state: State): Readiness {
  const unmetGateIds = state.releaseGates
    .filter((g) => g.mandatory && g.status !== "PASS")
    .map((g) => g.id);
  return {
    ready:
      unmetGateIds.length === 0 &&
      state.overall.humanReleaseApproval === "GRANTED",
    unmetGateIds,
  };
}

const CRITICALITY_RANK: Record<BlockerCriticality, number> = {
  CRITICAL: 3,
  HIGH: 2,
  MEDIUM: 1,
  LOW: 0,
};

/** OPEN blockers only: blocksProduction desc, criticality desc, updatedAt asc */
export function rankBlockers(state: State): Blocker[] {
  return state.blockers
    .filter((b) => b.status === "OPEN")
    .sort((a, b) => {
      if (a.blocksProduction !== b.blocksProduction) {
        return a.blocksProduction ? -1 : 1;
      }
      const byCriticality = CRITICALITY_RANK[b.criticality] - CRITICALITY_RANK[a.criticality];
      if (byCriticality !== 0) return byCriticality;
      const at = Date.parse(a.updatedAt);
      const bt = Date.parse(b.updatedAt);
      const av = Number.isFinite(at) ? at : Number.POSITIVE_INFINITY;
      const bv = Number.isFinite(bt) ? bt : Number.POSITIVE_INFINITY;
      return av - bv; // older blockers surface first (they waited longer)
    });
}

/**
 * Next-best action precedence:
 *   1. an OPEN gate-regression blocker (id starts with "REG-") — its resolution;
 *   2. the top-ranked OPEN blocker — its recommendedResolution;
 *   3. fallback: work the READY items in the docs/ROADMAP.md open-items register.
 */
export function nextAction(state: State, head: string, now: number): NextAction {
  const ranked = rankBlockers(state);
  const regression = ranked.find((b) => b.id.startsWith("REG-"));
  if (regression) {
    return {
      text: regression.recommendedResolution,
      reason: `Gate regression ${regression.id} is open: ${regression.title}`,
      ref: regression.id,
    };
  }
  const top = ranked[0];
  if (top) {
    const ageMs = now - Date.parse(top.updatedAt);
    const age =
      Number.isFinite(ageMs) && ageMs > 0 ? `, open ${Math.floor(ageMs / (24 * 60 * 60 * 1000))}d` : "";
    return {
      text: top.recommendedResolution,
      reason: `Top-ranked open blocker ${top.id} (${top.criticality}${
        top.blocksProduction ? ", blocks production" : ""
      }${age})`,
      ref: top.id,
    };
  }
  return {
    text: "No open blockers — next: work the READY items in docs/ROADMAP.md",
    reason: `No open blockers at HEAD ${head}; the docs/ROADMAP.md open-items register holds the READY work items`,
  };
}

/** assemble the full computed projection in one place (route + CLI share it) */
export function computeState(state: State, head: string, now: number): Computed {
  return {
    dimensions: computeDimensions(state, head, now),
    blockersRanked: rankBlockers(state),
    nextAction: nextAction(state, head, now),
    readiness: computeReadiness(state),
    head,
  };
}

// ----------------------------------------------------------------------- git

let headCache: string | null = null;

/** one git probe, runtime- and resolution-agnostic. Runtime: prefer the Bun
 *  shell when present (plain-Bun contexts: mc.ts, tests); Next route workers
 *  run under node (boot contract: scripts/dev-supervisor.sh + package.json
 *  start), where the Bun global does not exist — fall back to
 *  node:child_process. Binary resolution: bare "git" can resolve to a broken
 *  shim inside sandboxed daemons even when an interactive shell resolves it
 *  fine (observed: exit 1 "'git' is not a git command"), so the probe walks a
 *  small candidate chain — MC_GIT_BIN escape hatch, PATH lookup, then the
 *  standard absolute locations — and reports "unknown" only if all fail. */
function gitShortHead(): string | null {
  const args = ["rev-parse", "--short", "HEAD"];
  const candidates = process.env.MC_GIT_BIN
    ? [process.env.MC_GIT_BIN]
    : ["git", "/usr/bin/git", "/bin/git"];
  for (const bin of candidates) {
    try {
      if (typeof Bun !== "undefined" && typeof Bun.spawnSync === "function") {
        const proc = Bun.spawnSync([bin, ...args], {
          cwd: repoRoot(),
          stdout: "pipe",
          stderr: "ignore",
        });
        if (proc.exitCode === 0) {
          const out = proc.stdout.toString().trim();
          if (out) return out;
        }
        continue;
      }
      const proc = nodeSpawnSync(bin, args, {
        cwd: repoRoot(),
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      if (proc.status === 0 && typeof proc.stdout === "string") {
        const out = proc.stdout.trim();
        if (out) return out;
      }
    } catch {
      // try the next candidate
    }
  }
  return null;
}

/** short HEAD sha via git at the repo root; "unknown" when git fails. Cached
 *  per process (the plan fixes this: freshness is commit-based per session). */
export function getHead(): string {
  if (headCache !== null) return headCache;
  let head = "unknown";
  try {
    const out = gitShortHead();
    if (out) head = out;
  } catch {
    // git unavailable — report "unknown" rather than guessing
  }
  headCache = head;
  return head;
}

// -------------------------------------------------------------------- helpers
// (exported for the CLI — shared transition guard, not a computation)

/** true when the milestone's evidence contains a FRESH PASS verification record */
export function hasFreshPassingRecord(
  state: State,
  milestoneId: string,
  head: string,
  now: number
): boolean {
  const m = state.milestones.find((x) => x.id === milestoneId);
  if (!m) return false;
  return m.evidence.some((id) => {
    const rec = state.verification.find((v) => v.id === id);
    return rec !== undefined && rec.result === "PASS" && freshness(rec, head, now) === "FRESH";
  });
}

/**
 * VERIFIED milestones whose evidence includes a record produced by the named
 * repo gate (`gate` tag, not a checkedWhat substring). This is the exact
 * population reconcile re-opens when that gate goes red — the standing
 * evidence of these milestones was that gate, so the regression invalidates it.
 */
export function milestonesVerifiedByGate(state: State, gate: GateName): Milestone[] {
  const gatedRecordIds = new Set(
    state.verification.filter((v) => v.gate === gate).map((v) => v.id)
  );
  if (gatedRecordIds.size === 0) return [];
  return state.milestones.filter(
    (m) => m.status === "VERIFIED" && m.evidence.some((id) => gatedRecordIds.has(id))
  );
}
