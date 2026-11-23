/**
 * Mission Control suite — state-schema and computation unit tests (pure, no
 * server; fixtures written to /tmp via writeStateAtomic, never the committed
 * seed) plus one E2E probe of GET /api/mission-control against the isolated
 * :3100 instance booted by tests/run.ts (VYBE_TEST_PORT, same as api.test.ts).
 *
 * Run: bun test tests/mission-control.test.ts   (or via bun run test)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  MILESTONE_STATUSES,
  StateSchema,
  type GateStatus,
  type Milestone,
  type MilestoneStatus,
  type State,
  type VerificationRecord,
} from "../src/lib/mission-control/schema";
import {
  appendHistory,
  computeDimensions,
  computeReadiness,
  freshness,
  milestonesVerifiedByGate,
  nextAction,
  rankBlockers,
  readState,
  writeStateAtomic,
} from "../src/lib/mission-control/state";

// ------------------------------------------------------------------ fixture
const HEAD = "abc1234";
const NOW = Date.parse("2026-11-15T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

const tmpDirs: string[] = [];
afterAll(() => {
  for (const dir of tmpDirs) rmSync(dir, { recursive: true, force: true });
});

function mkMilestone(id: string, status: MilestoneStatus, evidence: string[]): Milestone {
  return {
    id,
    areaId: "A1",
    title: `milestone ${id}`,
    objective: "objective",
    acceptanceCriteria: ["criterion"],
    tasks: [],
    dependencies: [],
    owner: "agent",
    order: 1,
    status,
    evidence,
    remainingWork: "",
  };
}

function mkRecord(id: string, commit: string, ts: number): VerificationRecord {
  return {
    id,
    checkedWhat: `probe of ${id}`,
    result: "PASS",
    timestamp: new Date(ts).toISOString(),
    commit,
    environment: "unit-test",
    evidenceRef: "tests/mission-control.test.ts",
  };
}

function mkBlocker(
  id: string,
  criticality: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW",
  blocksProduction: boolean,
  updatedAt: string,
  status: "OPEN" | "RESOLVED" = "OPEN"
) {
  return {
    id,
    title: `blocker ${id}`,
    criticality,
    businessImpact: "impact",
    dependencies: [],
    owner: "agent",
    recommendedResolution: `resolve ${id}`,
    blocksProduction,
    status,
    createdAt: updatedAt,
    updatedAt,
    source: "unit-test",
  };
}

function mkGate(id: string, mandatory: boolean, status: GateStatus) {
  return {
    id,
    title: `gate ${id}`,
    mandatory,
    status,
    evidence: "unit-test",
    checkedAt: "2026-11-15T00:00:00Z",
    commit: HEAD,
  };
}

/**
 * 6 milestones: 2 VERIFIED (one with a FRESH record, one with a STALE one),
 * 1 IMPLEMENTED_UNVERIFIED, 1 IN_PROGRESS, 1 UNKNOWN, 1 NOT_APPLICABLE.
 * Expected math: delivery 3/5, verification 1/5, evidenceConfidence 1/2,
 * productionReadiness 1/2 (G1 PASS, G2 UNVERIFIED, G3 optional FAIL).
 */
function baseState(): State {
  return {
    version: 1,
    product: { name: "VYBE", tagline: "test fixture", currentPhase: "unit-test" },
    overall: {
      status: "IN_DEVELOPMENT",
      humanReleaseApproval: "REQUIRED",
      updatedAt: "2026-11-15T00:00:00Z",
      updatedBy: "tests/mission-control.test.ts",
    },
    activity: { text: "unit fixture", since: "2026-11-15T00:00:00Z" },
    areas: [{ id: "A1", title: "Area", description: "description" }],
    milestones: [
      mkMilestone("M1", "VERIFIED", ["V-F"]),
      mkMilestone("M2", "IMPLEMENTED_UNVERIFIED", []),
      mkMilestone("M3", "IN_PROGRESS", []),
      mkMilestone("M4", "UNKNOWN", []),
      mkMilestone("M5", "NOT_APPLICABLE", []),
      mkMilestone("M6", "VERIFIED", ["V-S"]),
    ],
    verification: [
      mkRecord("V-F", HEAD, NOW - DAY),
      mkRecord("V-S", "dead000", NOW - DAY),
    ],
    blockers: [
      mkBlocker("bA", "HIGH", false, "2026-11-10T00:00:00Z"),
      mkBlocker("bB", "MEDIUM", true, "2026-11-13T00:00:00Z"),
      mkBlocker("bC", "CRITICAL", false, "2026-11-09T00:00:00Z"),
      mkBlocker("bD", "HIGH", false, "2026-11-11T00:00:00Z"),
      mkBlocker("bE", "CRITICAL", true, "2026-11-08T00:00:00Z", "RESOLVED"),
    ],
    releaseGates: [mkGate("G1", true, "PASS"), mkGate("G2", true, "UNVERIFIED"), mkGate("G3", false, "FAIL")],
    history: [],
  };
}

const clone = (s: State): State => JSON.parse(JSON.stringify(s)) as State;

// -------------------------------------------------------------------- tests
describe("mission-control schema", () => {
  test("accepts a well-formed state and rejects unknown enum values / version", () => {
    expect(StateSchema.safeParse(baseState()).success).toBe(true);

    const badStatus = clone(baseState());
    badStatus.milestones[0].status = "DONE"; // not one of the 7 milestone statuses
    expect(StateSchema.safeParse(badStatus).success).toBe(false);

    const badGate = clone(baseState());
    badGate.releaseGates[0].status = "GREEN"; // not one of the 4 gate statuses
    expect(StateSchema.safeParse(badGate).success).toBe(false);

    const badVersion = clone(baseState());
    badVersion.version = 2;
    expect(StateSchema.safeParse(badVersion).success).toBe(false);

    // list-typed fields reject primitives (plan test-plan: "non-list primitive shapes")
    const badDeps = clone(baseState());
    (badDeps.milestones[0] as unknown as { dependencies: string }).dependencies = "MC-102";
    expect(StateSchema.safeParse(badDeps).success).toBe(false);

    const badEvidence = clone(baseState());
    (badEvidence.milestones[0] as unknown as { evidence: string }).evidence = "V-F";
    expect(StateSchema.safeParse(badEvidence).success).toBe(false);
  });
});

describe("state IO", () => {
  test("writeStateAtomic round-trips through readState and creates nested dirs", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "mc-state-test-"));
    tmpDirs.push(dir);
    const file = path.join(dir, "nested", "deeper", "state.json"); // mkdir -p path
    const state = baseState();
    writeStateAtomic(file, state);
    const back = readState(file);
    expect(back.version).toBe(1);
    expect(back.milestones).toHaveLength(6);
    expect(back.milestones[0].evidence).toEqual(["V-F"]);
  });

  test("readState is fail-closed on corrupt or schema-invalid files", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "mc-state-test-"));
    tmpDirs.push(dir);
    const garbage = path.join(dir, "garbage.json");
    writeFileSync(garbage, "{ not json", "utf8");
    expect(() => readState(garbage)).toThrow(/not valid JSON/);

    const invalid = path.join(dir, "invalid.json");
    const bad = clone(baseState());
    bad.releaseGates[0].status = "GREEN" as GateStatus;
    writeFileSync(invalid, JSON.stringify(bad), "utf8");
    expect(() => readState(invalid)).toThrow(/failed schema validation/);
  });

  test("appendHistory numbers ids H-<max+1> across gaps and from empty", () => {
    const state = baseState();
    state.history = [
      { id: "H-1", ts: "2026-11-15T00:00:00Z", actor: "t", type: "SEED", ref: "state", note: "n" },
      { id: "H-3", ts: "2026-11-15T00:00:00Z", actor: "t", type: "GATE", ref: "G1", note: "n" },
    ];
    expect(appendHistory(state, { ts: "t", actor: "t", type: "GATE", ref: "G1", note: "n" }).id).toBe("H-4");
    expect(appendHistory(baseState(), { ts: "t", actor: "t", type: "SEED", ref: "state", note: "n" }).id).toBe("H-1");
  });
});

describe("computations", () => {
  test("freshness: commit mismatch is STALE; 14-day boundary is inclusive", () => {
    const rec = mkRecord("V-B", HEAD, NOW - DAY);
    expect(freshness(rec, "other999", NOW)).toBe("STALE"); // commit mismatch
    expect(freshness(rec, HEAD, NOW)).toBe("FRESH");
    expect(freshness(mkRecord("V-E", HEAD, NOW - 14 * DAY), HEAD, NOW)).toBe("FRESH"); // exactly 14d
    expect(freshness(mkRecord("V-L", HEAD, NOW - 14 * DAY - 1), HEAD, NOW)).toBe("STALE"); // 14d + 1ms
  });

  test("dimensions: UNKNOWN/NOT_APPLICABLE excluded from numerators, NA from denominators", () => {
    const d = computeDimensions(baseState(), HEAD, NOW);
    // delivery: (VERIFIED 2 + IMPLEMENTED_UNVERIFIED 1) / (6 - NOT_APPLICABLE 1)
    expect(d.delivery).toEqual({ passed: 3, total: 5, ratio: 0.6 });
    // verification: only M1 is VERIFIED with a FRESH record (M6's record is stale)
    expect(d.verification).toEqual({ passed: 1, total: 5, ratio: 0.2 });
    expect(d.evidenceConfidence).toEqual({ passed: 1, total: 2, ratio: 0.5 });
    expect(d.productionReadiness).toEqual({ passed: 1, total: 2, ratio: 0.5 });
    expect(d.statusBreakdown).toEqual({
      VERIFIED: 2,
      IMPLEMENTED_UNVERIFIED: 1,
      IN_PROGRESS: 1,
      BLOCKED: 0,
      NOT_STARTED: 0,
      UNKNOWN: 1,
      NOT_APPLICABLE: 1,
    });
    expect(Object.keys(d.statusBreakdown).sort()).toEqual([...MILESTONE_STATUSES].sort());
  });

  test("readiness: UNVERIFIED mandatory gate blocks even with GRANTED; approval REQUIRED blocks all-PASS", () => {
    // seed-like shape: G2 UNVERIFIED, approval REQUIRED -> false, G2 unmet
    const s1 = baseState();
    const r1 = computeReadiness(s1);
    expect(r1.ready).toBe(false);
    expect(r1.unmetGateIds).toEqual(["G2"]);

    // approval GRANTED but a mandatory gate UNVERIFIED -> still false
    const s2 = clone(baseState());
    s2.overall.humanReleaseApproval = "GRANTED";
    const r2 = computeReadiness(s2);
    expect(r2.ready).toBe(false);
    expect(r2.unmetGateIds).toEqual(["G2"]);

    // all mandatory PASS + REQUIRED -> false
    const s3 = clone(baseState());
    s3.releaseGates[1].status = "PASS";
    expect(computeReadiness(s3).ready).toBe(false);

    // all mandatory PASS + GRANTED -> true, no unmet gates
    const s4 = clone(baseState());
    s4.releaseGates[1].status = "PASS";
    s4.overall.humanReleaseApproval = "GRANTED";
    const r4 = computeReadiness(s4);
    expect(r4.ready).toBe(true);
    expect(r4.unmetGateIds).toEqual([]);
  });

  test("rankBlockers: blocksProduction first, then criticality, then updatedAt asc; RESOLVED excluded", () => {
    const ranked = rankBlockers(baseState());
    // bB: production-blocking (beats everything); bC: CRITICAL; bA before bD
    // (both HIGH, bA older); bE is RESOLVED and must not appear
    expect(ranked.map((b) => b.id)).toEqual(["bB", "bC", "bA", "bD"]);
  });

  test("nextAction: REG- blocker beats the top-ranked normal blocker; fallback with none open", () => {
    const s1 = clone(baseState());
    s1.blockers.push(mkBlocker("REG-M1", "LOW", false, "2026-11-01T00:00:00Z"));
    const a1 = nextAction(s1, HEAD, NOW);
    expect(a1.ref).toBe("REG-M1"); // gate regression wins over bB (production-blocking)
    expect(a1.text).toBe("resolve REG-M1");

    const a2 = nextAction(baseState(), HEAD, NOW);
    expect(a2.ref).toBe("bB"); // top-ranked OPEN blocker -> its resolution
    expect(a2.text).toBe("resolve bB");

    const s3 = baseState();
    for (const b of s3.blockers) b.status = "RESOLVED";
    const a3 = nextAction(s3, HEAD, NOW);
    expect(a3.text.startsWith("No open blockers")).toBe(true);
  });

  test("milestonesVerifiedByGate: explicit gate tags scope the reconcile re-open population", () => {
    // untagged records never match — no checkedWhat-substring heuristics
    expect(milestonesVerifiedByGate(baseState(), "verify")).toEqual([]);
    expect(milestonesVerifiedByGate(baseState(), "test")).toEqual([]);

    // tag V-F (cited by VERIFIED M1) as verify-gated; M6's V-S stays untagged
    const s1 = clone(baseState());
    s1.verification[0].gate = "verify";
    expect(milestonesVerifiedByGate(s1, "verify").map((m) => m.id)).toEqual(["M1"]);
    expect(milestonesVerifiedByGate(s1, "test")).toEqual([]);

    // scoping is gate-based, not freshness-based: a stale-commit verify record
    // still selects its milestone (the gate verdict, not the freshness, decides)
    const s2 = clone(s1);
    s2.verification[1].gate = "verify";
    expect(milestonesVerifiedByGate(s2, "verify").map((m) => m.id)).toEqual(["M1", "M6"]);
  });
});

// ---------------------------------------------------------------- E2E probe
// Mirrors api.test.ts: the isolated server comes from tests/run.ts on :3100.
// [R25] the endpoint is ADMIN-gated now, so the probe signs in as the seeded
// admin (same credentials as api.test.ts) and also asserts the unauthenticated
// request is rejected — the regression this round fixed.
describe("GET /api/mission-control (E2E)", () => {
  const PORT = Number(process.env.VYBE_TEST_PORT || 3100);
  const BASE = `http://localhost:${PORT}`;

  test("rejects unauthenticated access (401)", async () => {
    const res = await fetch(`${BASE}/api/mission-control`);
    expect(res.status).toBe(401);
  });

  test("returns the seeded state with computed dimensions under the ok() envelope", async () => {
    const login = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "admin@vybe.io", password: "Admin123!" }),
    });
    expect(login.status).toBe(200);
    const setCookie = login.headers.get("set-cookie") ?? "";
    const cookie = setCookie.split(";")[0];
    expect(cookie).toContain("vybe_session");

    const res = await fetch(`${BASE}/api/mission-control`, {
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(200);

    type McResponse = {
      ok: boolean;
      data?: {
        state: State;
        computed: { head: string; dimensions: Record<string, unknown>; readiness: { ready: boolean } };
      };
    };
    const json = (await res.json()) as McResponse;
    expect(json.ok).toBe(true);

    const parsed = StateSchema.safeParse(json.data?.state);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const mc101 = parsed.data.milestones.find((m) => m.id === "MC-101");
      expect(mc101?.status).toBe("VERIFIED");
    }

    expect(typeof json.data?.computed.head).toBe("string");
    expect((json.data?.computed.head ?? "").length).toBeGreaterThanOrEqual(7);

    const dims = json.data?.computed.dimensions ?? {};
    for (const key of ["delivery", "verification", "productionReadiness", "evidenceConfidence"]) {
      expect(key in dims).toBe(true);
    }
    // seeded reality: mandatory gates UNVERIFIED + approval REQUIRED -> not ready
    expect(json.data?.computed.readiness.ready).toBe(false);
  });
});
