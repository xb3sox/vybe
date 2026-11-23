#!/usr/bin/env bun
/**
 * VYBE convention gate — the automated arm of docs/CONSTITUTION.md.
 *
 * Enforced rules: C-L6 (elevation policy) · C-ARC1 (runtime origins) ·
 * C-SEC5 (secret hygiene) · C-X1 (doc-path integrity) · C-CI1 (workflow files
 * parse) · emoji-free runtime surfaces (see constitution §5 for the seed.ts exception).
 *
 * Zero dependencies. Scans git-tracked files only (respects .gitignore).
 * Exits 1 on any violation; prints a summary otherwise.
 * Run: bun scripts/check-conventions.ts  (also wired into `bun run verify`)
 */
import { existsSync, readFileSync } from "node:fs";

type Violation = { rule: string; file: string; line: number; detail: string };

const violations: Violation[] = [];

// --- tracked files only: untracked scratch (CONTEXT.md, .env) is never scanned ---
const gitList = Bun.spawnSync(["git", "ls-files", "-z"]);
if (gitList.exitCode !== 0 || gitList.stdout.toString().trim() === "") {
  // fail closed: an unknown scope must never read as "conventions OK"
  console.error("conventions gate: `git ls-files` returned nothing — run inside the repository.");
  process.exit(1);
}
const tracked = gitList.stdout
  .toString()
  .split("\0")
  .filter(Boolean);

const under = (file: string, dir: string) => file.startsWith(dir.endsWith("/") ? dir : `${dir}/`);
const isCode = (file: string) => /\.(ts|tsx|mts|cts)$/.test(file);
const isText = (file: string) =>
  !/\.(png|jpe?g|webp|gif|ico|svg|woff2?|db|sqlite)$/.test(file) &&
  !/(^|\/)(bun\.lock|package-lock\.json)$/.test(file);

/** Scan every non-comment line of a file with `regex`; report hits as violations.
 *  All patterns passed here MUST be global — a non-global exec() in the loop
 *  below never returns null and would hang the gate on the violation path. */
function scan(file: string, rule: string, regex: RegExp, explain: (match: string) => string) {
  // structural fail-safe: a non-global regex here would hang the gate (exec
  // never returns null) — fail loudly at the call site instead
  if (!regex.global) throw new Error(`check-conventions: pattern for ${rule} must be global`);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return; // unreadable (binary/permissions) — other checks cover tracked text
  }
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) continue;
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(raw)) !== null) {
      violations.push({ rule, file, line: i + 1, detail: explain(match[0]) });
    }
  }
}

// --- C-L6: elevation policy (docs/CONVENTIONS.md "Visual system") -------------
// Custom surfaces under src/components/vybe/** and src/app/** may use only the
// sanctioned elevations: .shadow-rest (one static featured surface — the hero
// SearchBar) and shadow-none resets. R49 retired hover elevation entirely
// (hover feedback = color/border/opacity transitions only). Tailwind
// shadow-*/drop-shadow-*/boxShadow literals are banned in that scope;
// src/components/ui/* keep library defaults.
const ELEVATION = /(?:\bshadow-(?!rest\b|none\b)[a-z0-9-]+|\bdrop-shadow-[a-z0-9-]+|\bboxShadow\s*:)/g;
for (const file of tracked) {
  if (!isCode(file)) continue;
  if (!under(file, "src/components/vybe") && !under(file, "src/app")) continue;
  scan(file, "C-L6", ELEVATION, (m) =>
    `unsanctioned elevation "${m.trim()}" — use .shadow-rest (static, hero SearchBar) / shadow-none; hover feedback is color/border/opacity only, no hover elevation (R49; docs/CONVENTIONS.md Visual system)`
  );
}

// --- C-ARC1: runtime origins must be relative ---------------------------------
// fetch()/io()/new WebSocket() in src/** and mini-services/** must take
// relative URLs (gateway contract: cross-service via /?XTransformPort=...).
// Tooling scripts and docs are out of scope; CSP connect-src 'self' backstops.
const ORIGIN = /(?<![\w.$])(?:fetch|io)\s*\(\s*['"`][^'"`]*(?:https?:\/\/|localhost:\d{2,5})|new\s+WebSocket\s*\(\s*['"`][^'"`]*(?:https?:\/\/|localhost:\d{2,5})/g;
for (const file of tracked) {
  if (!isCode(file)) continue;
  if (!under(file, "src") && !under(file, "mini-services")) continue;
  scan(file, "C-ARC1", ORIGIN, (m) =>
    `runtime call uses an absolute/port origin ("${m.trim().slice(0, 48)}…") — keep URLs relative (docs/CONSTITUTION.md C-ARC1)`
  );
}

// --- C-SEC5: secret hygiene over all tracked text ------------------------------
const SECRET_PATTERNS: Array<[string, RegExp]> = [
  ["private key block", /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g],
  ["AWS access key id", /\bAKIA[0-9A-Z]{16}\b/g],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g],
  ["OpenAI-style key", /\bsk-(?:ant-)?(?:proj-)?[A-Za-z0-9_-]{20,}\b/g],
  ["Slack token", /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g],
  // Hex-only by design: C-SEC5 documents AUTH_SECRET as 64-hex, and the E2E
  // harness's non-hex dev-only literal (tests/run.ts) must not false-positive.
  ["AUTH_SECRET literal", /\bAUTH_SECRET\s*[:=]\s*["'`]?[0-9a-fA-F]{32,}/g],
  ["credentialed DSN", /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^:\s'"`]+:[^@\s'"`]+@/g],
];
for (const file of tracked) {
  if (!isText(file)) continue;
  for (const [label, pattern] of SECRET_PATTERNS) {
    scan(file, "C-SEC5", pattern, () => `possible ${label} committed to the repository`);
  }
}

// --- emoji guard: runtime surfaces stay glyph-free -----------------------------
// src/** and mini-services/** (UI copy, logs, data shown in the app),
// non-comment lines only. scripts/seed.ts is a documented exception
// (constitution §5): CLI UX and community icon data resolved by CommunityGlyph.
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{1F1E6}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/gu;
for (const file of tracked) {
  if (!isCode(file)) continue;
  if (!under(file, "src") && !under(file, "mini-services")) continue;
  scan(file, "C-X5", EMOJI, (m) =>
    `emoji "${m.trim()}" in runtime surface — use lucide icons / icon keys (DS-4 icon system)`
  );
}

// --- C-X1: doc-path integrity — routing docs may not reference dead paths ------
const ROUTING_SOURCES = [
  "AGENTS.md",
  "README.md",
  "docs/CONSTITUTION.md",
  "docs/PROJECT.md",
  "docs/ARCHITECTURE.md",
  "docs/DECISIONS.md",
  "docs/CONVENTIONS.md",
  "docs/ROADMAP.md",
  "docs/PROGRESS.md",
  "docs/EVIDENCE.md",
  ".agents/skills/create-feature/SKILL.md",
];
// R27 consolidation (ADR-004): docs/baselines.md + docs/traceability.md merged into
// docs/EVIDENCE.md; docs/backlog.md absorbed into docs/ROADMAP.md (open items) and
// docs/EVIDENCE.md (ops protocol) — both already scanned above, so coverage is
// preserved or increased (the former traceability content itself became scanned).
// db/ holds runtime artifacts (git-ignored SQLite files) — referenced by docs
// legitimately but never guaranteed to exist; not a repo-structure path.
// R35 follow-through: the same holds for git-ignored artifacts under tracked
// dirs (tests/.test-run.log — generated by `bun run test`, absent on a fresh
// checkout), so an ignore match exempts the existence check below (fail-closed
// otherwise: any error reads as not-ignored and the path must exist).
const REPO_PATH = /^(src|docs|scripts|tests|prisma|mini-services|public|\.agents)\//;
for (const source of ROUTING_SOURCES) {
  if (!existsSync(source)) {
    violations.push({ rule: "C-X1", file: source, line: 0, detail: "routing source listed in the gate is missing" });
    continue;
  }
  const text = readFileSync(source, "utf8");
  for (const match of text.matchAll(/`([^`\n]+)`/g)) {
    // strip common file:line references — validate the path part only
    const path = match[1].trim().replace(/:\d+$/, "");
    if (!REPO_PATH.test(path) || path.includes("*") || /\s/.test(path)) continue;
    // git-ignored generated artifact (db/ precedent generalized) — exists only
    // after the workflow that generates it has run; not a dangling-doc defect.
    if (Bun.spawnSync(["git", "check-ignore", "-q", "--", path]).exitCode === 0) continue;
    if (!existsSync(path)) {
      const line = text.slice(0, match.index ?? 0).split("\n").length;
      violations.push({ rule: "C-X1", file: source, line, detail: `referenced path does not exist: ${path}` });
    }
  }
}

// --- C-CI1: workflow files must parse ------------------------------------------
// A workflow YAML that fails to parse is rejected at run creation (zero jobs, no
// check-run, and the run cannot be retried) — R66 shipped an inline nested mapping
// (`permissions: contents: read` on one line) and lost a CI run to exactly that.
// Bun's built-in parser keeps the gate zero-dependency; unavailable parser = skip loudly.
const workflowFiles = tracked.filter((f) => f.startsWith(".github/workflows/") && /\.ya?ml$/.test(f));
for (const file of workflowFiles) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (Bun as any).YAML.parse(readFileSync(file, "utf8"));
  } catch (e) {
    violations.push({
      rule: "C-CI1",
      file,
      line: 0,
      detail: `workflow file does not parse — GitHub rejects the run at creation: ${
        e instanceof Error ? e.message.split("\n")[0] : String(e)
      }`,
    });
  }
}

// --- report ---------------------------------------------------------------------
if (violations.length > 0) {
  violations.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  for (const v of violations) {
    console.error(`CONVENTION VIOLATION ${v.rule} ${v.file}:${v.line} — ${v.detail}`);
  }
  console.error(`\n${violations.length} convention violation(s). Fix or record a justified exception in docs/CONSTITUTION.md §5.`);
  process.exit(1);
}

console.log(
  `conventions OK — ${tracked.length} tracked files in scope; checks: elevation, origins, secrets, emoji, doc paths, workflow yaml (docs/CONSTITUTION.md)`
);
