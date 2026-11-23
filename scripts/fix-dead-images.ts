/// <reference types="bun-types" />
/**
 * [R60-B] image-integrity repair — one-off patch, run manually:
 *
 *   bun scripts/fix-dead-images.ts
 *
 * Problem: scripts/seed-images.json (120 CDN URLs) and the live db/custom.db
 * reference z-cdn object-store keys that were deleted upstream (HTTP 404,
 * NoSuchKey XML body). Dead URLs must never be "fixed" with db:seed — that
 * wipes every table — and the seed manifest is test-coupled (tests re-seed
 * db/test.db from it), so both artifacts have to be repaired in place.
 *
 * What this does:
 *  (a) probes every URL in scripts/seed-images.json — HEAD with a 5s
 *      AbortController (GET fallback when HEAD is inconclusive, redirects
 *      followed); HTTP 200 = alive, 404 = dead (the NoSuchKey body is read
 *      back as confirmation); transient network errors get one retry and are
 *      then reported as unknown — unknown URLs are never swapped;
 *  (b) builds per-image-set substitutions: for each dead URL, a LIVE URL from
 *      the same file, preferring one not already used in that image set
 *      (dedupe within the row; cross-experience reuse is acceptable demo
 *      data);
 *  (c) rewrites scripts/seed-images.json in place via occurrence-ordered
 *      surgical token replacement — the exact 1-space-indent JSON formatting
 *      is preserved byte-for-byte and only the dead URL strings change;
 *  (d) opens db/custom.db (never db/test.db) and for every Experience row
 *      whose images JSON array contains a dead URL, replaces just those
 *      entries: the column is read as a string, the dead tokens are swapped,
 *      and the string is written back otherwise unchanged.
 *
 * The dev server holds the DB (WAL), so SQLITE_BUSY / "database is locked"
 * is retried 3x with 2s sleeps on top of a busy_timeout pragma. Idempotent:
 * a second run probes a fully-live manifest and performs zero writes.
 */
import { PrismaClient } from "@prisma/client";
import { basename, resolve } from "node:path";

// ---------------------------------------------------------------- targets

const SEED_PATH = resolve(import.meta.dir, "seed-images.json");
const PROJECT_ROOT = resolve(import.meta.dir, "..");

const rawDbUrl = process.env.DATABASE_URL ?? `file:${resolve(PROJECT_ROOT, "db/custom.db")}`;
if (!rawDbUrl.startsWith("file:")) {
  fail(`Unsupported DATABASE_URL (expected a sqlite file: URL): ${rawDbUrl}`);
}
const dbPath = resolve(PROJECT_ROOT, rawDbUrl.slice("file:".length));
if (basename(dbPath) === "test.db") {
  fail("Refusing to run against db/test.db — this patch targets the live db/custom.db only.");
}

function fail(msg: string): never {
  console.error(`[fix-dead-images] FATAL: ${msg}`);
  process.exit(1);
}

const db = new PrismaClient({ datasources: { db: { url: `file:${dbPath}` } } });

// ---------------------------------------------------------------- probing

const PROBE_TIMEOUT_MS = 5000;
const PROBE_CONCURRENCY = 12;
const BUSY_RETRIES = 3;
const BUSY_RETRY_DELAY_MS = 2000;

type Liveness = "alive" | "dead" | "unknown";
interface ProbeResult {
  liveness: Liveness;
  note?: string;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), PROBE_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, redirect: "follow", signal: ac.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** One probe round: null status = network error / timeout (caller retries). */
async function probeOnce(url: string): Promise<{ status: number | null; body: string | null }> {
  let res: Response;
  try {
    res = await fetchWithTimeout(url, { method: "HEAD" });
  } catch {
    return { status: null, body: null };
  }
  if (res.status === 200) return { status: 200, body: null };
  if (res.status === 404) {
    // confirm the verdict with a GET so "dead" is backed by the 404 body
    // (NoSuchKey XML on this object store); a GET that revives wins.
    try {
      const get = await fetchWithTimeout(url, { method: "GET" });
      if (get.status === 200) {
        try {
          await get.body?.cancel();
        } catch {
          /* release the socket, best effort */
        }
        return { status: 200, body: null };
      }
      const body = await get.text().catch(() => "");
      return { status: get.status === 404 ? 404 : null, body: get.status === 404 ? body : null };
    } catch {
      return { status: 404, body: null }; // HEAD said 404; the GET flaked — still dead
    }
  }
  // HEAD inconclusive (e.g. 405/403 from a gateway) — fall back to GET
  try {
    res = await fetchWithTimeout(url, { method: "GET" });
  } catch {
    return { status: null, body: null };
  }
  if (res.status === 200) {
    try {
      await res.body?.cancel();
    } catch {
      /* release the socket, best effort */
    }
    return { status: 200, body: null };
  }
  const body = res.status === 404 ? await res.text().catch(() => "") : null;
  return { status: res.status, body };
}

async function probe(url: string): Promise<ProbeResult> {
  const first = await probeOnce(url);
  if (first.status === 200) return { liveness: "alive" };
  if (first.status === 404) {
    return { liveness: "dead", note: first.body?.includes("NoSuchKey") ? "404 NoSuchKey" : "404" };
  }
  // transient network failure — one retry, then classify as unknown
  const second = await probeOnce(url);
  if (second.status === 200) return { liveness: "alive" };
  if (second.status === 404) {
    return { liveness: "dead", note: second.body?.includes("NoSuchKey") ? "404 NoSuchKey" : "404" };
  }
  const note =
    first.status === null && second.status === null
      ? "network unreachable after retry"
      : `HTTP ${second.status ?? first.status}`;
  return { liveness: "unknown", note };
}

/** Bounded-concurrency map that preserves input order in the result. */
async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

// ---------------------------------------------------------------- helpers

function short(url: string): string {
  return url.slice(url.lastIndexOf("/") + 1);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Replace the (nth+1)-th occurrence of needle in haystack; null if absent. */
function replaceNth(haystack: string, needle: string, nth: number, replacement: string): string | null {
  let pos = -1;
  for (let k = 0; k <= nth; k++) {
    pos = haystack.indexOf(needle, k === 0 ? 0 : pos + needle.length);
    if (pos === -1) return null;
  }
  return haystack.slice(0, pos) + replacement + haystack.slice(pos + needle.length);
}

/**
 * Pick a live substitute: the first live URL (file order) not already present
 * in the row's set. If every live URL is already used in the row (not
 * possible for 6-photo demo rows against ~100 live URLs, but guarded), fall
 * back to reuse and say so.
 */
function pickSubstitute(rowSet: Set<string>, livePool: readonly string[]): { url: string; deduped: boolean } {
  for (const candidate of livePool) {
    if (!rowSet.has(candidate)) return { url: candidate, deduped: true };
  }
  return { url: livePool[0], deduped: false };
}

function isBusyError(e: unknown): boolean {
  const text = e instanceof Error ? e.message : String(e);
  const code =
    typeof e === "object" && e !== null && "code" in e ? String((e as Record<string, unknown>).code) : "";
  return code === "P2034" || text.includes("database is locked") || text.includes("SQLITE_BUSY");
}

async function withBusyRetry<T>(label: string, fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt >= BUSY_RETRIES || !isBusyError(e)) throw e;
      console.log(`  [busy] ${label}: database locked — retry ${attempt + 1}/${BUSY_RETRIES} after 2s`);
      await sleep(BUSY_RETRY_DELAY_MS);
    }
  }
}

// ---------------------------------------------------------------- data type

type SeedData = Record<string, string[]>;

function isSeedData(v: unknown): v is SeedData {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  for (const urls of Object.values(v as Record<string, unknown>)) {
    if (!Array.isArray(urls) || !urls.every((u) => typeof u === "string")) return false;
  }
  return true;
}

// ---------------------------------------------------------------- main

async function main(): Promise<void> {
  console.log("[fix-dead-images] image-integrity repair");
  console.log(`  seed: ${SEED_PATH}`);
  console.log(`  db  : ${dbPath}\n`);

  // ---------- (a) probe every URL in the seed manifest ----------
  const raw = await Bun.file(SEED_PATH).text();
  const parsed: unknown = JSON.parse(raw);
  if (!isSeedData(parsed)) fail("scripts/seed-images.json is not a map of string arrays — refusing to touch it");

  // Surgical occurrence-ordered replacement assumes rows walked in parsed
  // order == physical order in the file. Integer-like keys ("1".."20") sort
  // numerically in JS, which matches the file, but assert it anyway.
  const fileKeyOrder = [...raw.matchAll(/^\s*"([^"]+)"\s*:\s*\[/gm)].map((m) => m[1]);
  const parsedKeyOrder = Object.keys(parsed);
  if (
    fileKeyOrder.length !== parsedKeyOrder.length ||
    fileKeyOrder.some((k, i) => k !== parsedKeyOrder[i])
  ) {
    fail("seed-images.json key order does not match parsed key order — refusing surgical rewrite");
  }

  const rows = parsedKeyOrder.map((key) => ({ key, urls: parsed[key] }));
  const allUrls: string[] = [];
  {
    const seen = new Set<string>();
    for (const { urls } of rows) {
      for (const u of urls) {
        if (!seen.has(u)) {
          seen.add(u);
          allUrls.push(u);
        }
      }
    }
  }
  const totalSlots = rows.reduce((sum, r) => sum + r.urls.length, 0);

  console.log(`probing ${allUrls.length} unique URLs (${totalSlots} slots) at concurrency ${PROBE_CONCURRENCY}...`);
  const probeResults = await mapLimit(allUrls, PROBE_CONCURRENCY, (u) => probe(u));
  const probes = new Map<string, ProbeResult>(allUrls.map((u, i) => [u, probeResults[i]]));

  const deadSet = new Set<string>();
  const unknowns: { url: string; note?: string }[] = [];
  let aliveCount = 0;
  for (const [url, result] of probes) {
    if (result.liveness === "dead") deadSet.add(url);
    else if (result.liveness === "unknown") unknowns.push({ url, note: result.note });
    else aliveCount++;
  }
  console.log(
    `probe summary: alive ${aliveCount} | dead ${deadSet.size} | unknown ${unknowns.length}\n`
  );
  for (const [url, result] of probes) {
    if (result.liveness === "dead") console.log(`  dead    ${short(url)} (${result.note ?? "404"})`);
  }
  for (const u of unknowns) {
    console.log(`  UNKNOWN ${short(u.url)} (${u.note ?? "unclassified"}) — left untouched`);
  }

  const livePool = allUrls.filter((u) => probes.get(u)?.liveness === "alive");
  if (deadSet.size > 0 && livePool.length === 0) {
    fail("every seed URL is dead or unclassified — no live substitute exists; nothing written");
  }

  // ---------- (b)+(c) rewrite seed-images.json in place ----------
  let rawNext = raw;
  const nextSeed: SeedData = {};
  const occurrenceUsed = new Map<string, number>();
  let seedSwaps = 0;
  let seedRowsChanged = 0;
  for (const { key, urls } of rows) {
    const rowSet = new Set<string>(urls);
    const nextUrls = [...urls];
    let rowChanged = false;
    for (let i = 0; i < urls.length; i++) {
      const u = urls[i];
      if (!deadSet.has(u)) continue;
      const pick = pickSubstitute(rowSet, livePool);
      if (!pick.deduped) {
        console.log(`  [warn] "${key}": no unused live URL left — substituting ${short(pick.url)} as a row-local duplicate`);
      }
      const nth = occurrenceUsed.get(u) ?? 0;
      const swapped = replaceNth(rawNext, JSON.stringify(u), nth, JSON.stringify(pick.url));
      if (swapped === null) {
        fail(`internal error: occurrence ${nth} of ${u} not found in seed-images.json — nothing written yet`);
      }
      rawNext = swapped;
      occurrenceUsed.set(u, nth + 1);
      rowSet.add(pick.url);
      nextUrls[i] = pick.url;
      rowChanged = true;
      seedSwaps++;
      console.log(`  seed "${key}"[${i}]  ${short(u)}  ->  ${short(pick.url)}`);
    }
    if (rowChanged) seedRowsChanged++;
    nextSeed[key] = nextUrls;
  }

  // integrity gates before the write: valid JSON, expected structure, no dead
  // URLs left, and the same line count (surgical swap keeps formatting).
  const reparsed: unknown = JSON.parse(rawNext);
  if (!isSeedData(reparsed)) fail("rewritten seed text no longer parses as a map of string arrays");
  if (JSON.stringify(reparsed) !== JSON.stringify(nextSeed)) {
    fail("rewritten seed text does not match the expected substitution — refusing to write");
  }
  if (Object.values(reparsed).some((urls) => urls.some((u) => deadSet.has(u)))) {
    fail("a dead URL survived the seed rewrite — refusing to write");
  }
  if (rawNext.split("\n").length !== raw.split("\n").length) {
    fail("rewrite changed the line count — refusing to write (formatting drift)");
  }

  if (seedSwaps > 0) {
    await Bun.write(SEED_PATH, rawNext);
    console.log(
      `\nseed-images.json rewritten in place: ${seedSwaps} dead URL slot(s) swapped across ${seedRowsChanged} image set(s)`
    );
  } else {
    console.log("\nseed-images.json: no dead URLs — file unchanged");
  }

  // ---------- (d) targeted UPDATEs on db/custom.db ----------
  await withBusyRetry("PRAGMA busy_timeout", () =>
    db.$queryRawUnsafe("PRAGMA busy_timeout=8000")
  );
  const experiences = await db.experience.findMany({
    select: { id: true, title: true, images: true },
    orderBy: { createdAt: "asc" },
  });
  console.log(`\ndb: scanning ${experiences.length} Experience rows for dead URLs`);

  let dbRowsUpdated = 0;
  let dbSwaps = 0;
  for (const exp of experiences) {
    let images: string[];
    try {
      const parsedImages: unknown = JSON.parse(exp.images);
      if (!Array.isArray(parsedImages) || !parsedImages.every((u) => typeof u === "string")) {
        console.log(`  [skip] "${exp.title}": images column is not a JSON string array`);
        continue;
      }
      images = parsedImages as string[];
    } catch {
      console.log(`  [skip] "${exp.title}": images column is not valid JSON`);
      continue;
    }
    const offManifest = images.filter((u) => !probes.has(u));
    if (offManifest.length > 0) {
      console.log(
        `  [note] "${exp.title}": ${offManifest.length} URL(s) absent from the seed manifest — liveness unclassified, left untouched`
      );
    }
    const deadIndices = images.map((u, i) => (deadSet.has(u) ? i : -1)).filter((i) => i >= 0);
    if (deadIndices.length === 0) continue;

    const rowSet = new Set<string>(images);
    const nextImages = [...images];
    let rawImages = exp.images;
    const rowOccurrence = new Map<string, number>();
    for (const i of deadIndices) {
      const deadUrl = images[i];
      const pick = pickSubstitute(rowSet, livePool);
      if (!pick.deduped) {
        console.log(`  [warn] "${exp.title}": no unused live URL left — substituting ${short(pick.url)} as a row-local duplicate`);
      }
      const nth = rowOccurrence.get(deadUrl) ?? 0;
      const swapped = replaceNth(rawImages, JSON.stringify(deadUrl), nth, JSON.stringify(pick.url));
      if (swapped === null) {
        fail(`internal error: occurrence ${nth} of ${deadUrl} not found in row ${exp.id} — nothing written for this row`);
      }
      rawImages = swapped;
      rowOccurrence.set(deadUrl, nth + 1);
      rowSet.add(pick.url);
      nextImages[i] = pick.url;
      dbSwaps++;
      console.log(`  db "${exp.title}" [${i}]  ${short(deadUrl)}  ->  ${short(pick.url)}`);
    }

    // the images column re-serialized identically: same string, tokens swapped
    if (JSON.stringify(JSON.parse(rawImages)) !== JSON.stringify(nextImages)) {
      fail(`serialization drift on row ${exp.id} — refusing the update`);
    }
    await withBusyRetry(`update Experience ${exp.id}`, () =>
      db.experience.update({ where: { id: exp.id }, data: { images: rawImages } })
    );
    dbRowsUpdated++;
  }

  console.log(`\ndb: ${dbRowsUpdated} row(s) updated, ${dbSwaps} dead entr(ies) swapped`);

  // ---------- in-script verification ----------
  const after = await Bun.file(SEED_PATH).text();
  const afterData: unknown = JSON.parse(after);
  if (!isSeedData(afterData)) fail("on-disk seed file no longer parses after the run");
  const afterSlots = Object.values(afterData).flat();
  const remainingDead = afterSlots.filter((u) => deadSet.has(u)).length;
  const remainingUnknown = afterSlots.filter((u) => probes.get(u)?.liveness === "unknown").length;
  const aliveSlots = afterSlots.filter((u) => probes.get(u)?.liveness === "alive").length;

  const dbRemaining = await db.experience.findMany({
    select: { id: true, images: true },
    where: {},
  });
  const dbRowsStillDead = dbRemaining.filter((r) => {
    try {
      return (JSON.parse(r.images) as string[]).some((u) => deadSet.has(u));
    } catch {
      return false;
    }
  }).length;

  console.log("\nverify —");
  console.log(`  seed-images.json: ${aliveSlots}/${afterSlots.length} slots probed alive, dead remaining: ${remainingDead}, unknown remaining: ${remainingUnknown}`);
  console.log(`  db rows still containing a probed-dead URL: ${dbRowsStillDead} (must be 0)`);
  if (remainingDead > 0 || dbRowsStillDead > 0) {
    fail("verification failed — dead URLs survived somewhere");
  }

  console.log("\n[fix-dead-images] complete.");
  if (seedSwaps === 0 && dbSwaps === 0) {
    console.log("idempotent no-op: nothing was dead, nothing was written.");
  }
}

main()
  .catch((e: unknown) => {
    console.error("[fix-dead-images] failed:", e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
