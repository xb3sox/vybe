#!/usr/bin/env bun
/**
 * Mission Control CLI — the ONLY sanctioned writer of project-state/state.json.
 *
 * Every mutation follows the same spine: zod-validate inputs -> mutate in
 * memory -> append history -> atomic write (tmp + rename). Unknown ids and
 * invalid transitions are refused with exit 1; reads never mutate.
 *
 * Commands:
 *   show                                   pretty summary (dimensions, next
 *                                          action, top blockers, gates)
 *   verify --id MC-xxx --result pass|fail|unverified
 *          --checked-what "..." --env "..." --ref "..." [--commit <sha>]
 *   set-status --id MC-xxx --status <MilestoneStatus> --note "..."
 *   add-blocker --title "..." --criticality low|medium|high|critical
 *               --impact "..." --owner "..." --resolution "..."
 *               [--blocks-production] [--source "..."]
 *   resolve-blocker --id B-x --note "..."
 *   set-gate --id G-xxx --status pass|fail|unverified|na --evidence "..."
 *   set-approval --decision granted|declined --note "..."
 *   set-activity --text "..." [--since ISO]
 *   reconcile [--with-tests]
 *
 * Common flag: --file <path> — state-file override (default resolves to
 * <repo-root>/project-state/state.json derived from import.meta.dir).
 * Run: bun scripts/mc.ts <command> [flags]
 */
import path from "node:path";
import { z } from "zod";
import {
  appendHistory,
  computeState,
  getHead,
  hasFreshPassingRecord,
  milestonesVerifiedByGate,
  readState,
  writeStateAtomic,
} from "../src/lib/mission-control/state";
import {
  MilestoneStatusSchema,
  type Blocker,
  type State,
} from "../src/lib/mission-control/schema";

// [R5-E-8 pattern] repo root from this file's location, never cwd
const ROOT = path.resolve(import.meta.dir, "..");
const DEFAULT_STATE_FILE = path.join(ROOT, "project-state", "state.json");
const ACTOR = "agent/mc-cli";

// ---------------------------------------------------------------- arg parsing

const BOOL_FLAGS = new Set(["with-tests", "blocks-production", "help"]);

type Flags = Record<string, string | boolean | undefined>;

function parseArgs(argv: string[]): { command: string | null; flags: Flags } {
  let command: string | null = null;
  const flags: Flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      if (command === null) command = arg;
      continue;
    }
    const eq = arg.indexOf("=");
    const key = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    if (eq !== -1) {
      flags[key] = arg.slice(eq + 1);
      continue;
    }
    if (BOOL_FLAGS.has(key)) {
      flags[key] = true;
      continue;
    }
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) {
      flags[key] = true; // value-less flag — zod will reject where a string is required
      continue;
    }
    flags[key] = next;
    i++;
  }
  return { command, flags };
}

const USAGE = `usage: bun scripts/mc.ts <command> [flags] [--file <path>]

commands:
  show
  verify --id MC-xxx --result pass|fail|unverified --checked-what "..." --env "..." --ref "..." [--commit <sha>] [--gate verify|test]
  set-status --id MC-xxx --status <VERIFIED|IMPLEMENTED_UNVERIFIED|IN_PROGRESS|BLOCKED|NOT_STARTED|UNKNOWN|NOT_APPLICABLE> --note "..."
  add-blocker --title "..." --criticality low|medium|high|critical --impact "..." --owner "..." --resolution "..." [--blocks-production] [--source "..."]
  resolve-blocker --id B-x --note "..."
  set-gate --id G-xxx --status pass|fail|unverified|na --evidence "..."
  set-approval --decision granted|declined --note "..."
  set-activity --text "..." [--since ISO]
  reconcile [--with-tests]`;

function die(msg: string): never {
  console.error(`[mc] ${msg}`);
  process.exit(1);
}

function nowIso(): string {
  return new Date().toISOString();
}

/** validates CLI inputs with zod; prints every issue and exits 1 on failure */
function parseInput<T extends z.ZodType>(schema: T, raw: unknown): z.infer<T> {
  const r = schema.safeParse(raw);
  if (!r.success) {
    const fmt = (i: z.ZodError["issues"][number]) =>
      `${i.path.join(".") || "input"}: ${i.message}`;
    die(`invalid arguments — ${r.error.issues.map(fmt).join("; ")}\n${USAGE}`);
  }
  return r.data;
}

/** next sequential id: prefix + sep + (max numeric suffix over existing + 1) */
function nextNumberedId(prefix: string, ids: string[], sep: string): string {
  const re = new RegExp(`^${prefix}${sep}(\\d+)$`);
  let max = 0;
  for (const id of ids) {
    const m = re.exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${sep}${max + 1}`;
}

function stampOverall(state: State, ts: string, by: string = ACTOR): void {
  state.overall.updatedAt = ts;
  state.overall.updatedBy = by;
}

/**
 * find-or-create the CRITICAL, production-blocking REG-* blocker; an existing
 * (possibly resolved) one is reopened/refreshed instead of duplicated
 */
function ensureRegressionBlocker(
  state: State,
  id: string,
  title: string,
  resolution: string,
  ts: string
): "created" | "refreshed" {
  const existing = state.blockers.find((b) => b.id === id);
  if (existing) {
    existing.status = "OPEN";
    existing.updatedAt = ts;
    return "refreshed";
  }
  const blocker: Blocker = {
    id,
    title,
    criticality: "CRITICAL",
    businessImpact: "Automated gate regression — verification evidence no longer holds",
    dependencies: [],
    owner: "agent",
    recommendedResolution: resolution,
    blocksProduction: true,
    status: "OPEN",
    createdAt: ts,
    updatedAt: ts,
    source: "scripts/mc.ts auto-blocker",
  };
  state.blockers.push(blocker);
  return "created";
}

function str(flags: Flags, key: string): string | undefined {
  const v = flags[key];
  return typeof v === "string" ? v : undefined;
}

// ------------------------------------------------------------------- commands

function cmdShow(state: State, file: string): void {
  const head = getHead();
  const now = Date.now();
  const computed = computeState(state, head, now);
  const pct = (r: number) => `${Math.round(r * 100)}%`;
  const d = computed.dimensions;

  console.log(`[mc] ${state.product.name} — Mission Control (${file})`);
  console.log(`    phase: ${state.product.currentPhase}`);
  console.log(
    `    overall: ${state.overall.status} | approval: ${state.overall.humanReleaseApproval} | updated ${state.overall.updatedAt} by ${state.overall.updatedBy}`
  );
  console.log(`    activity: ${state.activity.text} (since ${state.activity.since})`);
  console.log(`    HEAD: ${head}`);
  console.log("");
  console.log("Dimensions");
  const rows: Array<[string, { passed: number; total: number; ratio: number }]> = [
    ["delivery", d.delivery],
    ["verification", d.verification],
    ["productionReadiness", d.productionReadiness],
    ["evidenceConfidence", d.evidenceConfidence],
  ];
  for (const [name, dim] of rows) {
    console.log(`  ${name.padEnd(21)} ${dim.passed}/${dim.total} (${pct(dim.ratio)})`);
  }
  console.log(`  statusBreakdown: ${state.milestones.length} milestones`);
  for (const [status, count] of Object.entries(d.statusBreakdown)) {
    if (count > 0) console.log(`    ${status}: ${count}`);
  }
  console.log("");
  console.log("Next action");
  console.log(`  ${computed.nextAction.text}`);
  console.log(`  (reason: ${computed.nextAction.reason})`);
  console.log("");
  if (computed.blockersRanked.length > 0) {
    console.log("Top open blockers (ranked)");
    for (const [i, b] of computed.blockersRanked.slice(0, 5).entries()) {
      console.log(
        `  ${i + 1}. ${b.id} [${b.criticality}${b.blocksProduction ? ", blocks production" : ""}] ${b.title}`
      );
    }
    console.log("");
  }
  const mandatory = state.releaseGates.filter((g) => g.mandatory);
  const mandatoryPass = mandatory.filter((g) => g.status === "PASS").length;
  console.log(`Release gates (mandatory): ${mandatoryPass}/${mandatory.length} PASS`);
  const unmet = mandatory.filter((g) => g.status !== "PASS");
  for (const g of unmet) {
    console.log(`  unmet: ${g.id} (${g.status}) — ${g.title}`);
  }
  const optionalGates = state.releaseGates.filter((g) => !g.mandatory);
  for (const g of optionalGates) {
    console.log(`  optional: ${g.id} (${g.status}) — ${g.title}`);
  }
  if (state.history.length > 0) {
    console.log("");
    console.log("Recent history");
    for (const h of state.history.slice(-5)) {
      console.log(`  ${h.id} ${h.type} ${h.ref} — ${h.note}`);
    }
  }
}

function cmdVerify(state: State, flags: Flags, file: string): void {
  const input = parseInput(
    z.object({
      id: z.string().min(1),
      result: z.enum(["pass", "fail", "unverified"]),
      "checked-what": z.string().min(1),
      env: z.string().min(1),
      ref: z.string().min(1),
      commit: z.string().min(1).optional(),
      gate: z.enum(["verify", "test"]).optional(),
    }),
    {
      id: flags.id,
      result: flags.result,
      "checked-what": flags["checked-what"],
      env: flags.env,
      ref: flags.ref,
      commit: flags.commit,
      gate: flags.gate,
    }
  );

  const milestone = state.milestones.find((m) => m.id === input.id);
  if (!milestone) {
    die(`unknown milestone id "${input.id}" — known ids: ${state.milestones.map((m) => m.id).join(", ")}`);
  }

  const ts = nowIso();
  const head = getHead();
  const commit = input.commit ?? head;
  const result = input.result.toUpperCase() as "PASS" | "FAIL" | "UNVERIFIED";
  const record = {
    id: nextNumberedId("V", state.verification.map((v) => v.id), "-"),
    checkedWhat: input["checked-what"],
    result,
    timestamp: ts,
    commit,
    environment: input.env,
    evidenceRef: input.ref,
    ...(input.gate !== undefined ? { gate: input.gate } : {}),
  };
  state.verification.push(record);
  milestone.evidence.push(record.id);

  const from = milestone.status;
  const notes: string[] = [`${record.id} appended (${result})`];

  if (result === "PASS" || result === "FAIL") {
    milestone.status = result === "PASS" ? "VERIFIED" : "BLOCKED";
    notes.push(`${milestone.id} -> ${milestone.status} (was ${from})`);
    appendHistory(state, {
      ts,
      actor: ACTOR,
      type: "VERIFICATION",
      ref: record.id,
      from,
      to: milestone.status,
      note: `${result.toLowerCase()} on ${milestone.id}: ${input["checked-what"]} (${input.env}, ${input.ref})`,
    });
  } else {
    appendHistory(state, {
      ts,
      actor: ACTOR,
      type: "VERIFICATION",
      ref: record.id,
      note: `unverified probe on ${milestone.id}: ${input["checked-what"]} (${input.env}, ${input.ref}); status unchanged`,
    });
  }

  if (result === "FAIL") {
    const regId = `REG-${milestone.id}`;
    const outcome = ensureRegressionBlocker(
      state,
      regId,
      `Verify gate failed for ${milestone.id}`,
      `Investigate failing record ${record.id} (${input["checked-what"]}), fix the root cause, then re-run: mc verify --id ${milestone.id} --result pass`,
      ts
    );
    notes.push(`auto-blocker ${regId} ${outcome}`);
    appendHistory(state, {
      ts,
      actor: ACTOR,
      type: "BLOCKER",
      ref: regId,
      note: `auto-blocker ${outcome} after FAIL record ${record.id} on ${milestone.id}`,
    });
  }

  stampOverall(state, ts);
  writeStateAtomic(file, state);
  console.log(`[mc] ${notes.join("; ")}; state written to ${file}`);
}

function cmdSetStatus(state: State, flags: Flags, file: string): void {
  const input = parseInput(
    z.object({
      id: z.string().min(1),
      status: MilestoneStatusSchema,
      note: z.string().min(1),
    }),
    { id: flags.id, status: flags.status, note: flags.note }
  );

  const milestone = state.milestones.find((m) => m.id === input.id);
  if (!milestone) {
    die(`unknown milestone id "${input.id}" — known ids: ${state.milestones.map((m) => m.id).join(", ")}`);
  }

  // invalid transition: VERIFIED without at least one FRESH PASS record
  if (input.status === "VERIFIED") {
    const head = getHead();
    if (!hasFreshPassingRecord(state, milestone.id, head, Date.now())) {
      die(
        `refusing to set ${milestone.id} to VERIFIED: its evidence holds no FRESH PASS verification record at HEAD ${head} — run 'mc verify --id ${milestone.id} --result pass ...' first`
      );
    }
  }

  const ts = nowIso();
  const from = milestone.status;
  milestone.status = input.status;
  stampOverall(state, ts);
  const entry = appendHistory(state, {
    ts,
    actor: ACTOR,
    type: "STATUS_CHANGE",
    ref: milestone.id,
    from,
    to: milestone.status,
    note: input.note,
  });
  writeStateAtomic(file, state);
  console.log(
    `[mc] ${milestone.id} ${from} -> ${milestone.status}; history ${entry.id} appended; state written to ${file}`
  );
}

function cmdAddBlocker(state: State, flags: Flags, file: string): void {
  const input = parseInput(
    z.object({
      title: z.string().min(1),
      criticality: z.enum(["low", "medium", "high", "critical"]),
      impact: z.string().min(1),
      owner: z.string().min(1),
      resolution: z.string().min(1),
      source: z.string().min(1).optional(),
      "blocks-production": z.boolean().optional(),
    }),
    {
      title: flags.title,
      criticality: flags.criticality,
      impact: flags.impact,
      owner: flags.owner,
      resolution: flags.resolution,
      source: flags.source,
      "blocks-production": flags["blocks-production"],
    }
  );

  const ts = nowIso();
  const id = nextNumberedId("B", state.blockers.map((b) => b.id), "");
  const blocker: Blocker = {
    id,
    title: input.title,
    criticality: input.criticality.toUpperCase() as "LOW" | "MEDIUM" | "HIGH" | "CRITICAL",
    businessImpact: input.impact,
    dependencies: [],
    owner: input.owner,
    recommendedResolution: input.resolution,
    blocksProduction: input["blocks-production"] === true,
    status: "OPEN",
    createdAt: ts,
    updatedAt: ts,
    source: input.source ?? "scripts/mc.ts add-blocker",
  };
  state.blockers.push(blocker);
  stampOverall(state, ts);
  const entry = appendHistory(state, {
    ts,
    actor: ACTOR,
    type: "BLOCKER",
    ref: id,
    note: `blocker added: ${input.title}`,
  });
  writeStateAtomic(file, state);
  console.log(`[mc] blocker ${id} added (${blocker.criticality}); history ${entry.id} appended; state written to ${file}`);
}

function cmdResolveBlocker(state: State, flags: Flags, file: string): void {
  const input = parseInput(
    z.object({ id: z.string().min(1), note: z.string().min(1) }),
    { id: flags.id, note: flags.note }
  );

  const blocker = state.blockers.find((b) => b.id === input.id);
  if (!blocker) {
    die(`unknown blocker id "${input.id}" — known ids: ${state.blockers.map((b) => b.id).join(", ")}`);
  }
  if (blocker.status === "RESOLVED") {
    die(`blocker ${blocker.id} is already RESOLVED — nothing to do`);
  }

  const ts = nowIso();
  const from = blocker.status;
  blocker.status = "RESOLVED";
  blocker.updatedAt = ts;
  stampOverall(state, ts);
  const entry = appendHistory(state, {
    ts,
    actor: ACTOR,
    type: "BLOCKER",
    ref: blocker.id,
    from,
    to: "RESOLVED",
    note: input.note,
  });
  writeStateAtomic(file, state);
  console.log(`[mc] blocker ${blocker.id} RESOLVED; history ${entry.id} appended; state written to ${file}`);
}

function cmdSetGate(state: State, flags: Flags, file: string): void {
  const input = parseInput(
    z.object({
      id: z.string().min(1),
      status: z.enum(["pass", "fail", "unverified", "na"]),
      evidence: z.string().min(1),
    }),
    { id: flags.id, status: flags.status, evidence: flags.evidence }
  );

  const gate = state.releaseGates.find((g) => g.id === input.id);
  if (!gate) {
    die(`unknown gate id "${input.id}" — known ids: ${state.releaseGates.map((g) => g.id).join(", ")}`);
  }

  const mapped = (
    { pass: "PASS", fail: "FAIL", unverified: "UNVERIFIED", na: "NOT_APPLICABLE" } as const
  )[input.status];
  const ts = nowIso();
  const from = gate.status;
  gate.status = mapped;
  gate.evidence = input.evidence;
  gate.checkedAt = ts;
  gate.commit = getHead();
  stampOverall(state, ts);
  const entry = appendHistory(state, {
    ts,
    actor: ACTOR,
    type: "GATE",
    ref: gate.id,
    from,
    to: mapped,
    note: `gate ${gate.id} ${from} -> ${mapped}: ${input.evidence}`,
  });
  writeStateAtomic(file, state);
  console.log(`[mc] gate ${gate.id} ${from} -> ${mapped}; history ${entry.id} appended; state written to ${file}`);
}

function cmdSetApproval(state: State, flags: Flags, file: string): void {
  const input = parseInput(
    z.object({ decision: z.enum(["granted", "declined"]), note: z.string().min(1) }),
    { decision: flags.decision, note: flags.note }
  );

  // Human approval boundary — print BEFORE applying (plan mandate).
  console.log("[mc] Human approval boundary: this command must only be run on explicit human instruction.");

  const mapped = input.decision.toUpperCase() as "GRANTED" | "DECLINED";
  const ts = nowIso();
  const from = state.overall.humanReleaseApproval;
  state.overall.humanReleaseApproval = mapped;
  stampOverall(state, ts, "human/via-mc-cli");
  const entry = appendHistory(state, {
    ts,
    actor: "human/via-mc-cli",
    type: "APPROVAL",
    ref: "overall.humanReleaseApproval",
    from,
    to: mapped,
    note: input.note,
  });
  writeStateAtomic(file, state);
  console.log(`[mc] humanReleaseApproval ${from} -> ${mapped}; history ${entry.id} appended; state written to ${file}`);
}

/** Refresh the activity narrative (the 'activity' line of `mc show`). The narrative is a
 *  summary, never evidence — the ledger (history + verification records) stays append-only. */
function cmdSetActivity(state: State, flags: Flags, file: string): void {
  const input = parseInput(
    z.object({ text: z.string().min(1), since: z.string().min(1).optional() }),
    { text: flags.text, since: flags.since }
  );
  const ts = nowIso();
  state.activity.text = input.text;
  // a new narrative starts now unless the caller pins its start explicitly
  state.activity.since = input.since ?? ts;
  stampOverall(state, ts);
  const entry = appendHistory(state, {
    ts,
    actor: ACTOR,
    type: "STATUS_CHANGE",
    ref: "activity",
    from: "previous narrative superseded (kept in git history)",
    to: input.text.length > 200 ? `${input.text.slice(0, 197)}...` : input.text,
    note: "activity narrative refreshed via 'mc set-activity'",
  });
  writeStateAtomic(file, state);
  console.log(`c] activity updated; history ${entry.id} appended; state written to ${file}`);
}

function cmdReconcile(state: State, flags: Flags, file: string): void {
  console.log("[mc] reconcile: running 'bun run verify' ...");
  const verifyProc = Bun.spawnSync(["bun", "run", "verify"], {
    cwd: ROOT,
    stdout: "inherit",
    stderr: "inherit",
  });
  const verifyExit = verifyProc.exitCode ?? 1;
  console.log(`[mc] reconcile: verify gate exit ${verifyExit}`);

  let testExit: number | null = null;
  if (flags["with-tests"] === true) {
    console.log("[mc] reconcile: running 'bun run test' ...");
    const testProc = Bun.spawnSync(["bun", "run", "test"], {
      cwd: ROOT,
      stdout: "inherit",
      stderr: "inherit",
    });
    testExit = testProc.exitCode ?? 1;
    console.log(`[mc] reconcile: test gate exit ${testExit}`);
  }

  const head = getHead();
  const now = Date.now();
  // freshness is computed, never stored — report it as of this run
  const dims = computeState(state, head, now).dimensions;
  console.log(
    `[mc] freshness recomputed at ${head}: ${dims.evidenceConfidence.passed}/${dims.evidenceConfidence.total} verification records FRESH`
  );

  const notes: string[] = [`verify exit ${verifyExit}`];
  if (testExit !== null) notes.push(`test exit ${testExit}`);

  // gate regression: re-open VERIFIED milestones whose standing evidence was
  // produced by the verify gate (explicit `gate: "verify"` tag) — ONLY on an
  // actual verify failure
  if (verifyExit !== 0) {
    const gated = milestonesVerifiedByGate(state, "verify");
    for (const m of gated) {
      m.status = "IN_PROGRESS";
    }
    if (gated.length > 0) {
      const ts = nowIso();
      const outcome = ensureRegressionBlocker(
        state,
        "REG-GATE",
        "Verify gate regression detected by reconcile",
        "Run 'bun run verify', fix the root cause, then re-verify each affected milestone with 'mc verify --result pass'",
        ts
      );
      notes.push(`reopened verify-gated ${gated.map((m) => m.id).join(",")} -> IN_PROGRESS`);
      notes.push(`auto-blocker REG-GATE ${outcome}`);
    } else {
      notes.push("no verify-gated milestones to reopen");
    }
  }

  const ts = nowIso();
  const entry = appendHistory(state, {
    ts,
    actor: ACTOR,
    type: "RECONCILE",
    ref: "gates",
    note: `reconcile: ${notes.join("; ")}`,
  });
  writeStateAtomic(file, state);
  console.log(`[mc] history ${entry.id} (RECONCILE) appended; state written to ${file}`);

  const red = verifyExit !== 0 || (testExit !== null && testExit !== 0);
  if (red) {
    console.error("[mc] reconcile: gates RED (exit 1)");
    process.exit(1);
  }
  console.log("[mc] reconcile: gates GREEN (exit 0)");
}

// --------------------------------------------------------------------- main

function main(): void {
  const { command, flags } = parseArgs(Bun.argv.slice(2));

  if (command === null || flags.help === true) {
    console.error(USAGE);
    process.exit(command === null ? 1 : 0);
  }

  const file = str(flags, "file") ?? DEFAULT_STATE_FILE;

  // read-only commands and mutations both start from a validated read
  const state = readState(file);

  switch (command) {
    case "show":
      cmdShow(state, file);
      break;
    case "verify":
      cmdVerify(state, flags, file);
      break;
    case "set-status":
      cmdSetStatus(state, flags, file);
      break;
    case "add-blocker":
      cmdAddBlocker(state, flags, file);
      break;
    case "resolve-blocker":
      cmdResolveBlocker(state, flags, file);
      break;
    case "set-gate":
      cmdSetGate(state, flags, file);
      break;
    case "set-approval":
      cmdSetApproval(state, flags, file);
      break;
    case "set-activity":
      cmdSetActivity(state, flags, file);
      break;
    case "reconcile":
      cmdReconcile(state, flags, file);
      break;
    default:
      die(`unknown command "${command}"\n${USAGE}`);
  }
}

main();
