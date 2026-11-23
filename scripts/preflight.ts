/**
 * VYBE preflight — fail-closed environment validation with self-healing.
 *
 * Root-cause fix for a recurring sandbox failure class (AUDIT-R5 [ENV-1]):
 * sandbox resets regenerate `.env` with only DATABASE_URL, dropping AUTH_SECRET,
 * which made every authenticated API route 500 at runtime (src/lib/auth.ts
 * fails fast by design). This preflight runs BEFORE `next dev` / `next start`
 * so the app never boots into a half-configured state:
 *
 *   1. Ensures DATABASE_URL exists (never modifies an existing value).
 *   2. Generates a strong AUTH_SECRET (openssl-style 32-byte hex) when it is
 *      missing or shorter than 32 chars, appending it to .env.
 *   3. Adds sane dev defaults for optional vars (TRUST_PROXY / NEXT_PUBLIC_SITE_URL /
 *      CHAT_SERVICE_PORT) ONLY when absent.
 *   4. Verifies the Prisma database file exists and is queryable. When the DB
 *      probes EMPTY (the recurring sandbox-wipe failure class — AUDIT-R5
 *      [ENV-2], hit three times), preflight now AUTO-SEEDS the deterministic
 *      demo dataset instead of just warning: scripts/seed.ts refuses to run
 *      against a non-empty database (its own B-F1 guard), so an auto-seed can
 *      never wipe existing data — it only ever fills a truly empty DB. A
 *      failed auto-seed degrades to the previous behavior (warn + boot).
 *
 * Exit codes: 0 = env OK; 1 = unfixable configuration problem.
 * Run: bun scripts/preflight.ts
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ENV_PATH = resolve(ROOT, ".env");
const MIN_SECRET_LEN = 32;

function parseEnv(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    // strip matching surrounding quotes
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    map.set(key, value);
  }
  return map;
}

function serializeEnv(map: Map<string, string>, headerComments: string[]): string {
  // Preserve insertion order; values are written unquoted (none of ours need quoting).
  return (
    headerComments.join("\n") +
    "\n" +
    [...map.entries()].map(([k, v]) => `${k}=${v}`).join("\n") +
    "\n"
  );
}

async function main(): Promise<number> {
  const problems: string[] = [];
  const actions: string[] = [];

  let text = "";
  if (existsSync(ENV_PATH)) {
    text = readFileSync(ENV_PATH, "utf8");
    // [F8] pre-existing .env may be world-readable (creation below writes 0o600; old files never did) — tighten live; warn, never crash boot.
    try {
      chmodSync(ENV_PATH, 0o600);
    } catch (e) {
      console.warn(
        `[preflight] WARNING: could not tighten .env permissions (${
          e instanceof Error ? e.message : String(e)
        }) — continuing.`
      );
    }
  } else {
    actions.push(".env missing — created from scratch");
  }

  const env = parseEnv(text);

  // 1. DATABASE_URL — required; never modify an existing .env value. Adoption
  //    order: .env file value > platform-injected process.env > canonical
  //    project path. [Deploy-failure fix] a fresh deploy clone has no .env at
  //    all; the platform typically injects DATABASE_URL into the environment
  //    (AUDIT-R5 [ENV-1] — sandbox resets regenerate .env with only this key),
  //    so adopting it unblocks `bun run build` / `bun run start` there. The
  //    absolute fallback matches the project-canonical db/custom.db location.
  if (!env.get("DATABASE_URL")) {
    // Absolute path on purpose: Prisma resolves RELATIVE sqlite URLs against
    // prisma/schema.prisma (not CWD), so a relative fallback would create the
    // DB under prisma/db/ while the app looks in db/ — verified live.
    const adopted = process.env.DATABASE_URL || `file:${resolve(ROOT, "db/custom.db")}`;
    env.set("DATABASE_URL", adopted);
    actions.push(
      process.env.DATABASE_URL
        ? "DATABASE_URL missing from .env — adopted from the environment."
        : "DATABASE_URL missing — defaulted to the canonical db/custom.db (absolute path)."
    );
  }

  // 2. AUTH_SECRET — self-heal by generating a strong secret when absent/weak.
  // [R5-D-1] additionally reject KNOWN placeholders: the .env.example template
  // value is publicly committed — a verbatim copy must never ship as the real
  // signing key (it enables total auth bypass via forged HS256 JWTs).
  let exampleSecret = "";
  try {
    const exampleText = existsSync(resolve(ROOT, ".env.example"))
      ? readFileSync(resolve(ROOT, ".env.example"), "utf8")
      : "";
    exampleSecret = parseEnv(exampleText).get("AUTH_SECRET") ?? "";
  } catch {
    /* template missing is fine */
  }
  const currentSecret = env.get("AUTH_SECRET");
  const isPlaceholder =
    (!!currentSecret && currentSecret === exampleSecret) ||
    (!!currentSecret && /change-me|placeholder|example|paste-result/i.test(currentSecret));
  if (!currentSecret || currentSecret.length < MIN_SECRET_LEN || isPlaceholder) {
    const generated = randomBytes(32).toString("hex"); // 64 hex chars
    env.set("AUTH_SECRET", generated);
    if (isPlaceholder) {
      actions.push(
        "AUTH_SECRET was a publicly-known placeholder — replaced with a generated 64-char secret (this invalidates existing sessions)."
      );
    } else if (currentSecret) {
      actions.push(
        `AUTH_SECRET was ${currentSecret.length} chars (<${MIN_SECRET_LEN}) — replaced with a generated 64-char secret (this invalidates existing sessions).`
      );
    } else {
      actions.push("AUTH_SECRET missing — generated a 64-char secret and appended to .env.");
    }
  }

  // 3. Optional dev defaults — added only when absent (never override operator values).
  // [R5-D-2] TRUST_PROXY is deliberately NOT auto-set: defaulting it to 1 made
  // a bare (gateway-less) deployment trust attacker-controlled X-Forwarded-For
  // headers, minting a fresh rate-limit bucket per request and defeating
  // brute-force protection. Absence = conservative shared bucket (fails closed).
  // Operators behind the Caddy gateway set TRUST_PROXY=1 explicitly — see
  // .env.example.
  if (!env.has("NEXT_PUBLIC_SITE_URL")) {
    env.set("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    actions.push("NEXT_PUBLIC_SITE_URL absent — defaulted to http://localhost:3000.");
  }
  if (!env.has("CHAT_SERVICE_PORT")) {
    env.set("CHAT_SERVICE_PORT", "3003");
    actions.push("CHAT_SERVICE_PORT absent — defaulted to 3003.");
  }

  // Write back only if we changed something.
  const header = [
    "# VYBE runtime environment.",
    "# AUTO-HEALED by scripts/preflight.ts (missing keys are filled with safe defaults).",
    "# Do not commit. Secrets live only here.",
  ];
  const desired = serializeEnv(env, header);
  if (desired !== text) {
    writeFileSync(ENV_PATH, desired, { mode: 0o600 });
    actions.push(".env rewritten.");
  }

  // Report
  if (actions.length > 0) {
    for (const a of actions) console.log(`[preflight] ${a}`);
  }
  if (problems.length > 0) {
    for (const p of problems) console.error(`[preflight] FATAL: ${p}`);
    console.error("[preflight] Fix the issue(s) above, then retry.");
    return 1;
  }

  // 4. Database reachability — verify the SQLite file the URL points to exists
  //    and reports a user count. An EMPTY database (sandbox wipes recreate the
  //    file with 0 rows) used to surface as mysterious empty UI + broken demo
  //    logins after every restart; preflight now self-heals by seeding.
  const dbUrl = env.get("DATABASE_URL") || "";
  if (dbUrl.startsWith("file:")) {
    const dbFile = resolve(ROOT, dbUrl.slice("file:".length));
    if (!existsSync(dbFile)) {
      // [Deploy self-heal] a fresh deploy clone ships no SQLite file (db/*.db
      // is gitignored): create the directory, push the schema, then the probe
      // + auto-seed below fill demo data. Fail only if the DB still cannot
      // exist — booting without any database would 500 on every page.
      mkdirSync(dirname(dbFile), { recursive: true });
      console.log(
        "[preflight] database file missing — creating schema (prisma db push)..."
      );
      // [R66] The child MUST receive the resolved URL explicitly. An inherited
      // environment can carry a platform-injected DATABASE_URL pointing at ANOTHER
      // checkout; the Prisma CLI resolves process.env ahead of .env, so without this
      // the push lands in the wrong database and the probe below then fails closed on
      // the still-missing local file (observed 2026-11-23). Mirrors the seed spawn.
      Bun.spawnSync(["bun", "run", "db:push"], {
        cwd: ROOT,
        env: { ...process.env, DATABASE_URL: dbUrl },
        stdout: "inherit",
        stderr: "inherit",
      });
      if (!existsSync(dbFile)) {
        console.error(
          `[preflight] FATAL: database file could not be created at ${dbFile}. Run: bun run db:push && bun run db:seed`
        );
        return 1;
      }
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { PrismaClient } = require("@prisma/client");
      const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
      const count = await prisma.user.count();
      await prisma.$disconnect();
      console.log(`[preflight] database reachable — users: ${count}`);
      if (count === 0) {
        console.warn(
          "[preflight] database is EMPTY — auto-seeding demo data (seed refuses non-empty DBs, so existing data can never be wiped)..."
        );
        const seed = Bun.spawnSync(["bun", "scripts/seed.ts"], {
          cwd: ROOT,
          env: { ...process.env, DATABASE_URL: dbUrl },
          stdout: "inherit",
          stderr: "inherit",
        });
        if (seed.exitCode !== 0) {
          console.warn(
            "[preflight] WARNING: auto-seed failed — the app will boot with an empty marketplace. Run `bun run db:seed` manually."
          );
        } else {
          console.log("[preflight] auto-seed complete.");
        }
      }
    } catch (e) {
      console.warn(
        `[preflight] WARNING: could not probe database (${
          e instanceof Error ? e.message : String(e)
        }) — continuing.`
      );
    }
  }

  console.log("[preflight] environment OK");
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((e: unknown) => {
    console.error(
      `[preflight] FATAL: ${e instanceof Error ? e.message : String(e)}`
    );
    process.exit(1);
  });
