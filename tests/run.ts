/**
 * VYBE E2E orchestrator.
 *
 * Bun's test runner reaps spawned children, so the isolated Next.js server
 * under test must be managed OUTSIDE bun test. This script:
 *   1. pushes the schema to the isolated test DB (db/test.db)
 *   2. seeds it with the deterministic demo dataset
 *   3. starts an isolated `next dev` on port 3100 (own dist dir + AUTH_SECRET)
 *   4. waits for health, runs `bun test` over the api + chat socket suites,
 *      then tears down
 *
 * The developer's dev server (port 3000) and demo DB are never touched.
 */
import path from "node:path";
import { closeSync, openSync, writeSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

// [R5-E-8] derive the repo root from this file's location — a cwd-dependent
// TEST_DB made the suite operate on different databases when invoked from
// outside the project root (push/seed targeted the repo, the server used cwd)
const ROOT = path.resolve(import.meta.dir, "..");
const PORT = Number(process.env.VYBE_TEST_PORT || 3100);
const BASE = `http://localhost:${PORT}`;
// [A2-14] relative to the repo root instead of a hardcoded absolute path
const TEST_DB = `file:${path.join(ROOT, "db", "test.db")}`;
const AUTH_SECRET = "vybe-test-suite-secret-0123456789abcdef0123456789";

// [R35-QA] failure-output capture: every `bun test` invocation below is
// tee'd — the console keeps its live stream AND the full output is appended
// to tests/.test-run.log (already covered by the repo's `*.log` gitignore
// pattern, same as tests/.server.log) so a failed suite's output survives
// after the process is gone. Exit codes propagate untouched.
const TEST_LOG = path.join(ROOT, "tests", ".test-run.log");

/** run one `bun test` file, tee'ing stdout/stderr to the console and TEST_LOG */
async function runTestFile(file: string, env: Record<string, string>) {
  const logFd = openSync(TEST_LOG, "a");
  writeSync(logFd, `\n===== [${new Date().toISOString()}] bun test ${file} =====\n`);
  try {
    const proc = Bun.spawn(["bun", "test", file], {
      cwd: ROOT,
      env,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    // tee each stream as chunks arrive: the console keeps its own stream and
    // the log receives both, in arrival order
    const tee = async (stream: ReadableStream<Uint8Array>, toStdout: boolean) => {
      for await (const chunk of stream) {
        if (toStdout) process.stdout.write(chunk);
        else process.stderr.write(chunk);
        writeSync(logFd, chunk);
      }
    };
    await Promise.all([tee(proc.stdout, true), tee(proc.stderr, false)]);
    return { exitCode: await proc.exited };
  } finally {
    closeSync(logFd);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  // fresh capture log per orchestrator run (same discipline as .server.log)
  closeSync(openSync(TEST_LOG, "w"));

  // 0. make sure no stale instance is holding the port
  const stale = Bun.spawnSync(["pkill", "-f", `next dev -p ${PORT}`]);
  void stale;
  await sleep(500);

  // 1. schema push (isolated DB).
  // Round-4: start from a FRESH test db every run — the seed script now
  // refuses to wipe a non-empty database (B-F1 data-loss guard), so a stale
  // test.db from a previous run would abort the seed and the suite.
  const rm = Bun.spawnSync(["sh", "-c", "rm -f db/test.db db/test.db-journal && rm -rf .next-test"], {
    cwd: ROOT,
    stdout: "inherit",
    stderr: "inherit",
  });
  if (rm.exitCode !== 0) {
    console.error("failed to clear the previous test db");
    process.exit(1);
  }
  const push = Bun.spawnSync(["bunx", "prisma", "db", "push", "--skip-generate"], {
    cwd: ROOT,
    env: { ...process.env, DATABASE_URL: TEST_DB },
    stdout: "inherit",
    stderr: "inherit",
  });
  if (push.exitCode !== 0) {
    console.error("prisma db push failed");
    process.exit(1);
  }

  // 2. seed (FK-safe wipe + deterministic demo data)
  const seed = Bun.spawnSync(["bun", "scripts/seed.ts"], {
    cwd: ROOT,
    env: { ...process.env, DATABASE_URL: TEST_DB },
    stdout: "inherit",
    stderr: "inherit",
  });
  if (seed.exitCode !== 0) {
    console.error("seed failed");
    process.exit(1);
  }

  // 3. sanity: the seed actually landed in the TEST db
  const check = new PrismaClient({ datasources: { db: { url: TEST_DB } } });
  // [R5-GATE-1] the freshly created test db must run in WAL mode too — three
  // writers share it during the suite (API server, chat child, suite asserts)
  await check.$queryRawUnsafe("PRAGMA journal_mode=WAL");
  const users = await check.user.count();
  const experiences = await db_count(check);
  await check.$disconnect();
  if (users === 0 || experiences === 0) {
    console.error(`seed sanity failed (users=${users}, experiences=${experiences})`);
    process.exit(1);
  }
  console.log(`[orchestrator] test db seeded: ${users} users, ${experiences} experiences`);

  // 4. start the isolated server (detached process group so it survives bun test)
  const server = Bun.spawn(["bun", "next", "dev", "-p", String(PORT)], {
    cwd: ROOT,
    env: {
      ...process.env,
      DATABASE_URL: TEST_DB,
      AUTH_SECRET,
      // Round-4 quality gate: pin the proxy-trust flag so IP-keyed rate-limit
      // tests stay deterministic even on a fresh clone without a local .env.
      TRUST_PROXY: "1",
      // [R26] the forgot-password suite asserts the dev-only devResetToken
      // shortcut — explicit opt-in, mirroring the sandbox .env
      VYBE_DEV_RESET_TOKENS: "1",
      NEXT_DIST_DIR: ".next-test",
      PORT: String(PORT),
      // [R5-E-1] dedicated chat port so the instrumentation watchdog spawns a
      // chat child on :3103 — never colliding with (or killing) a dev chat
      // service on :3003; teardown targets it via the argv port marker
      CHAT_SERVICE_PORT: String(PORT + 3),
    },
    stdin: "ignore",
    stdout: Bun.file(path.join(ROOT, "tests", ".server.log")),
    stderr: Bun.file(path.join(ROOT, "tests", ".server.log")),
  });

  // 5. wait for health
  let healthy = false;
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`${BASE}/api`);
      if (res.status === 200) {
        healthy = true;
        break;
      }
    } catch {
      /* not up yet */
    }
    await sleep(1500);
  }
  if (!healthy) {
    console.error(`[orchestrator] server on :${PORT} never became healthy`);
    server.kill();
    process.exit(1);
  }
  console.log(`[orchestrator] server healthy on :${PORT}`);

  // 6. run the suite
  // [F20/Round-13] the chat socket suite runs as a SECOND `bun test` invocation
  // AFTER the api suite. Order matters and bun 1.3.x does not honor argv order
  // for multi-filter runs (discovery order wins), so two explicit invocations:
  // api first — its rate-limit probes ride tight budgets (exp-create 15/min per
  // host) and an extra warm-up phase in front of the api suite compresses its
  // timing enough to trip hostA's limiter with 429s — then chat, which only
  // touches fresh accounts. A failing file still reaches the teardown below
  // and the first non-zero exit code propagates.
  const testEnv = { ...process.env, VYBE_TEST_PORT: String(PORT), DATABASE_URL: TEST_DB };
  const apiRun = await runTestFile("tests/api.test.ts", testEnv);
  // [R18] mission-control suite runs between api and chat. It is independent
  // of the rate-limit budgets that shape the api-first ordering above (its
  // unit tests are pure and its single E2E probe is a read-only GET), so the
  // placement only keeps failure attribution deterministic.
  const missionControlRun = await runTestFile("tests/mission-control.test.ts", testEnv);
  const chatRun = await runTestFile("tests/chat.test.ts", testEnv);
  const firstFailure =
    (apiRun.exitCode ?? 1) !== 0
      ? apiRun
      : (missionControlRun.exitCode ?? 1) !== 0
        ? missionControlRun
        : chatRun;

  // 7. teardown — kill the whole detached process group
  try {
    process.kill(-server.pid, "SIGTERM");
  } catch {
    server.kill();
  }
  await sleep(1000);
  try {
    process.kill(-server.pid, "SIGKILL");
  } catch {
    /* already gone */
  }
  // [R5-E-1] the instrumentation watchdog spawns the chat child detached with
  // its own process group, so the group kill above misses it — target it via
  // the argv port marker (unique to watchdog-spawned children on the test port)
  Bun.spawnSync(["pkill", "-f", `index.ts --port=${PORT + 3}`]);

  process.exit(firstFailure.exitCode ?? 0);
}

async function db_count(db: PrismaClient) {
  return db.experience.count();
}

main();
