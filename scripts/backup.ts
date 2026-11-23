/**
 * VYBE backup / restore — the executable arm of the G-BACKUP runbook
 * (docs/ARCHITECTURE.md "Backups and restore"). Resolves blocker B4.
 *
 *   bun scripts/backup.ts                        backup: consistent SQLite snapshot + host uploads
 *   bun scripts/backup.ts --list                 list backups under backups/
 *   bun scripts/backup.ts --verify <backup>      integrity-check a backup; never touches the live DB
 *   bun scripts/backup.ts --restore <backup>     restore (the app MUST be stopped; --force overrides)
 *
 * Backup = `VACUUM INTO` after a WAL checkpoint: a transactionally consistent, compact copy
 * taken while the app keeps running (readers/writers are never blocked for long). The
 * host-upload directory (db/uploads/) lives outside the database and is copied alongside.
 * Restore = integrity-check the candidate (must be "ok" with >0 users), keep a pre-restore
 * safety copy of the live file, swap the file, drop stale -wal/-shm sidecars, restore uploads.
 *
 * DATABASE_URL adoption mirrors scripts/preflight.ts: the project-root .env value wins over
 * an inherited environment variable (a platform may inject a DATABASE_URL that points at a
 * DIFFERENT checkout — backing up the wrong database must be impossible), then the canonical
 * db/custom.db path. Zero dependencies beyond @prisma/client.
 */
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BACKUP_DIR = resolve(ROOT, "backups");
const KEEP = 14; // retention: newest 14 backups survive pruning
const MIN_USERS = 1; // a backup (or restore candidate) with zero users is treated as unusable

type Manifest = {
  id: string;
  createdAt: string;
  appVersion: string;
  source: string;
  dbFile: string;
  dbBytes: number;
  dbSha256: string;
  users: number;
  uploadFiles: number;
};

function parseEnvFile(path: string): Map<string, string> {
  const map = new Map<string, string>();
  if (!existsSync(path)) return map;
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    map.set(line.slice(0, eq).trim(), value);
  }
  return map;
}

/** .env value > inherited process.env > canonical db/custom.db (see header). */
function resolveDbUrl(): { url: string; origin: string } {
  const fromFile = parseEnvFile(resolve(ROOT, ".env")).get("DATABASE_URL");
  if (fromFile) return { url: fromFile, origin: ".env" };
  if (process.env.DATABASE_URL) return { url: process.env.DATABASE_URL, origin: "environment" };
  return { url: `file:${resolve(ROOT, "db/custom.db")}`, origin: "canonical default" };
}

function dbFileOf(url: string): string {
  if (!url.startsWith("file:")) {
    fail(`only SQLite "file:" URLs are supported (got a ${url.split(":")[0]} URL)`);
  }
  return resolve(ROOT, url.slice("file:".length));
}

function client(url: string): PrismaClient {
  return new PrismaClient({ datasources: { db: { url } } });
}

function sha256(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function countFiles(dir: string): number {
  if (!existsSync(dir)) return 0;
  let n = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) n += countFiles(join(dir, entry.name));
    else n += 1;
  }
  return n;
}

function timestampId(): string {
  return `vybe-${new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-")}`;
}

function fail(message: string): never {
  console.error(`[backup] FATAL: ${message}`);
  process.exit(1);
}

function backupDir(id: string): string {
  const dir = resolve(BACKUP_DIR, id);
  if (!existsSync(dir) || !existsSync(join(dir, "manifest.json"))) {
    fail(`no backup named "${id}" under ${BACKUP_DIR} (run --list)`);
  }
  return dir;
}

async function integrity(url: string): Promise<{ ok: boolean; users: number }> {
  const prisma = client(url);
  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ integrity_check: string }>>(
      "PRAGMA integrity_check"
    );
    const users = await prisma.user.count();
    return { ok: rows.length === 1 && rows[0].integrity_check === "ok", users };
  } finally {
    await prisma.$disconnect();
  }
}

async function backup(): Promise<void> {
  const { url, origin } = resolveDbUrl();
  const live = dbFileOf(url);
  if (!existsSync(live)) fail(`database not found at ${live} (from ${origin})`);
  const id = timestampId();
  const dir = resolve(BACKUP_DIR, id);
  mkdirSync(dir, { recursive: true });
  const target = join(dir, "custom.db");

  const prisma = client(url);
  try {
    // Fold the WAL into the main file first so the snapshot is complete on disk.
    await prisma.$queryRawUnsafe("PRAGMA wal_checkpoint(TRUNCATE)");
    const users = await prisma.user.count();
    // VACUUM INTO: consistent + compact copy; the live database stays online.
    await prisma.$queryRawUnsafe(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    const manifest: Manifest = {
      id,
      createdAt: new Date().toISOString(),
      appVersion: appVersion(),
      source: live,
      dbFile: "custom.db",
      dbBytes: statSync(target).size,
      dbSha256: sha256(target),
      users,
      uploadFiles: 0,
    };
    const uploads = resolve(ROOT, "db/uploads");
    if (existsSync(uploads)) {
      cpSync(uploads, join(dir, "uploads"), { recursive: true });
      manifest.uploadFiles = countFiles(join(dir, "uploads"));
    }
    writeFileSync(join(dir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(
      `[backup] ${id}: db ${(manifest.dbBytes / 1024).toFixed(0)} KB, ${users} users, ` +
        `${manifest.uploadFiles} upload files -> ${dir}`
    );
  } finally {
    await prisma.$disconnect();
  }

  // retention: newest KEEP survive, older are pruned (pre-restore safety copies included in the sort)
  const all = readdirSync(BACKUP_DIR)
    .map((name) => ({ name, dir: resolve(BACKUP_DIR, name) }))
    .filter((e) => statSync(e.dir).isDirectory() && existsSync(join(e.dir, "manifest.json")))
    .sort((a, b) => b.name.localeCompare(a.name));
  for (const old of all.slice(KEEP)) {
    rmSync(old.dir, { recursive: true, force: true });
    console.log(`[backup] pruned ${old.name} (retention ${KEEP})`);
  }
}

function appVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as {
      version?: string;
    };
    return pkg.version ?? "unknown";
  } catch {
    return "unknown";
  }
}

function list(): void {
  if (!existsSync(BACKUP_DIR)) {
    console.log(`[backup] no backups yet (${BACKUP_DIR} does not exist)`);
    return;
  }
  const entries = readdirSync(BACKUP_DIR).sort().reverse();
  if (entries.length === 0) {
    console.log(`[backup] no backups under ${BACKUP_DIR}`);
    return;
  }
  for (const name of entries) {
    const manifestPath = resolve(BACKUP_DIR, name, "manifest.json");
    if (!existsSync(manifestPath)) {
      console.log(`${name}  (no manifest — safety copy or incomplete)`);
      continue;
    }
    const m = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest;
    console.log(
      `${name}  ${new Date(m.createdAt).toISOString()}  ${(m.dbBytes / 1024).toFixed(0)} KB  ` +
        `${m.users} users  ${m.uploadFiles} uploads  sha256 ${m.dbSha256.slice(0, 12)}`
    );
  }
}

async function verify(id: string): Promise<void> {
  const dir = backupDir(id);
  const file = join(dir, "custom.db");
  if (!existsSync(file)) fail(`backup ${id} has no custom.db`);
  const m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Manifest;
  const digest = sha256(file);
  const { ok, users } = await integrity(`file:${file}`);
  const hashOk = digest === m.dbSha256;
  console.log(
    `[backup] ${id}: integrity ${ok ? "ok" : "CORRUPT"}, users ${users}, ` +
      `sha256 ${hashOk ? "matches manifest" : "MISMATCH"}`
  );
  if (!ok || users < MIN_USERS || !hashOk) {
    fail(`backup ${id} is NOT usable — do not restore it`);
  }
}

async function appLooksRunning(): Promise<boolean> {
  const port = process.env.PORT || "3000";
  try {
    const res = await fetch(`http://localhost:${port}/api`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function restore(id: string, force: boolean): Promise<void> {
  const dir = backupDir(id);
  const candidate = join(dir, "custom.db");
  const { ok, users } = await integrity(`file:${candidate}`);
  if (!ok || users < MIN_USERS) fail(`candidate ${id} failed its integrity check — refusing`);

  if (!force && (await appLooksRunning())) {
    fail(
      `something is serving on :${process.env.PORT || "3000"} — stop the app first ` +
        `(the live file must not be swapped under a running server), then re-run; --force overrides`
    );
  }

  const { url, origin } = resolveDbUrl();
  const live = dbFileOf(url);
  mkdirSync(dirname(live), { recursive: true });
  if (existsSync(live)) {
    // the file being replaced is always kept — a bad restore must itself be reversible
    const safety = resolve(BACKUP_DIR, `pre-restore-${timestampId()}.db`);
    copyFileSync(live, safety);
    console.log(`[backup] safety copy of the live database -> ${safety}`);
  }

  copyFileSync(candidate, live);
  for (const sidecar of [`${live}-wal`, `${live}-shm`, `${live}-journal`]) {
    if (existsSync(sidecar)) unlinkSync(sidecar);
  }

  const backupUploads = join(dir, "uploads");
  const liveUploads = resolve(ROOT, "db/uploads");
  if (existsSync(backupUploads)) {
    rmSync(liveUploads, { recursive: true, force: true });
    cpSync(backupUploads, liveUploads, { recursive: true });
    console.log(`[backup] uploads restored (${countFiles(liveUploads)} files)`);
  } else {
    console.log("[backup] NOTE: this backup carries no uploads directory — db/uploads left untouched");
  }

  const after = await integrity(url);
  console.log(
    `[backup] restored ${id} -> ${live} (from ${origin}); integrity ${after.ok ? "ok" : "CORRUPT"}, ${after.users} users`
  );
  console.log("[backup] next: bun scripts/preflight.ts, then start the app");
  if (!after.ok) process.exit(1);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const flag = (name: string) => args.includes(name);
  const valueOf = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  if (flag("--list")) return list();
  if (flag("--verify")) return verify(required(valueOf("--verify")));
  if (flag("--restore")) return restore(required(valueOf("--restore")), flag("--force"));
  return backup();
}

function required(value: string | undefined): string {
  if (!value) fail("missing <backup> id argument (run --list)");
  return value;
}

main().catch((e: unknown) => {
  fail(e instanceof Error ? e.message : String(e));
});
