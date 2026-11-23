import "server-only"; // [B22] never allow this module into a client bundle
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthError } from "./auth";

// ---------- response helpers ----------
// [B18] fail()/ok() accept optional response headers so 429s can carry
// `Retry-After` and cacheable GETs can carry `Cache-Control`.
export function ok<T>(data: T, status = 200, headers?: Record<string, string>) {
  return NextResponse.json({ ok: true, data }, { status, headers });
}

export function fail(error: string, status = 400, headers?: Record<string, string>) {
  // [A5-M8/R65] error responses are never cacheable: public-cache-enabled GET
  // paths (meta/experiences/reviews-recent) now ship Cache-Control on their
  // 200s, and a stale 429/4xx replayed from a heuristic cache entry would
  // pin the failure for a full max-age. Explicit no-store on every fail()
  // body (handleError routes through here too, so 422/500 are covered);
  // a caller-supplied Cache-Control would still override via the spread.
  return NextResponse.json({ ok: false, error }, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

// [B9] money hygiene — normalize any float math result to cent precision.
// Callers must round ONCE at the boundary (refundFor already rounds internally;
// fee chains call this per step so no double-rounding drift can accumulate).
export function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---------- money storage format ----------
// [T2] money is stored as INTEGER CENTS in the database; the API wire format
// stays USD dollars. These are the two single conversion points — no route may
// multiply/divide by 100 inline.

/** DB cents → wire dollars (single wire-conversion point; always cent-exact) */
export function centsToDollars(cents: number): number {
  return Math.round(cents) / 100;
}

/** wire dollars → DB cents (single ingestion point; half-up to the nearest cent) */
export function dollarsToCents(dollars: number): number {
  return Math.round(dollars * 100);
}

/**
 * [T2] replaces zod's float-division-based multipleOf(0.01), which false-rejects
 * valid 2dp values (e.g. 4.35 → 434.99999999999994). True when the value is a
 * finite number whose cents representation is an exact integer.
 */
export function isDollars2dp(v: number): boolean {
  return Number.isFinite(v) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
}

// ---------- unified error handling ----------
export function handleError(e: unknown) {
  if (e instanceof AuthError) return fail(e.message, e.status);
  if (e instanceof SyntaxError) {
    // req.json() throws SyntaxError on malformed JSON — quiet 400, no log noise
    console.debug("[api-error] invalid JSON body");
    return fail("Invalid JSON body", 400);
  }
  if (e instanceof ZodError) {
    // [A3-9] surface up to 3 issues (was: first issue only) so a single bad
    // payload shows every obvious problem at once. BACKWARD COMPAT: the first
    // issue stays the leading text, so clients/tests matching the old prefix
    // keep matching; extra issues are appended after a "; " separator.
    const fmt = (i: ZodError["issues"][number]) =>
      `${i.path.join(".") || "input"}: ${i.message}`;
    const msg = e.issues.length
      ? e.issues.slice(0, 3).map(fmt).join("; ")
      : "Invalid input";
    return fail(msg, 422);
  }
  console.error("[api-error]", e);
  return fail("Something went wrong on our side. Please try again.", 500);
}

// ---------- simple in-memory rate limiter ----------
// [B27][A1-5] Single-process in-memory coordination — move to a shared store
// before horizontal scale-out (audit A1-5). Applies to rateLimit(), the
// view-dedupe log in experiences/[id], the meta cache in /api/meta, and the
// conversation write paths that rely on SQLite's single-writer serialization.
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number
): { allowed: boolean; retryIn: number } {
  const now = Date.now();
  // prune expired buckets so the map stays bounded [TP1-15]
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (v.resetAt < now) buckets.delete(k);
  }
  // [QG-2] hard insertion ceiling: even under a flood of unique keys (e.g. XFF
  // rotation), refuse to grow the map past HARD_CAP by evicting the soonest-to-
  //-expire buckets — new keys inside the current window share the oldest slot's
  // budget instead of allocating fresh memory.
  const HARD_CAP = 10_000;
  if (buckets.size >= HARD_CAP && !buckets.has(key)) {
    let oldestKey: string | null = null;
    let oldestReset = Infinity;
    for (const [k, v] of buckets) {
      if (v.resetAt < oldestReset) {
        oldestReset = v.resetAt;
        oldestKey = k;
      }
    }
    if (oldestKey) buckets.delete(oldestKey);
  }
  const b = buckets.get(key);
  if (!b || b.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryIn: 0 };
  }
  if (b.count >= limit) {
    return { allowed: false, retryIn: Math.ceil((b.resetAt - now) / 1000) };
  }
  b.count += 1;
  return { allowed: true, retryIn: 0 };
}

export function clientIp(req: Request): string {
  // Trust model (Round-4 audit D-F2): client-supplied XFF/X-Real-IP headers are
  // fully attacker-controllable when the app is exposed without a proxy — a
  // spoofed header would mint a fresh rate-limit bucket per request, defeating
  // login brute-force protection. We therefore only honor proxy headers when
  // TRUST_PROXY=1 is explicitly set (documented topology: Caddy overwrites
  // X-Forwarded-For with {remote_host}, so the value is infrastructure-owned).
  // Without the flag, every caller shares one conservative bucket — limits get
  // stricter, never weaker, and header spoofing buys nothing.
  if (process.env.TRUST_PROXY === "1") {
    const xff = req.headers.get("x-forwarded-for");
    if (xff) return xff.split(",").pop()!.trim();
    return req.headers.get("x-real-ip") ?? "local";
  }
  return "direct-untrusted";
}

// ---------- json field utils ----------
export function parseJsonArray(s: string | null | undefined): string[] {
  if (!s) return [];
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

export function bookingCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 6; i++)
    s += chars[Math.floor(Math.random() * chars.length)];
  return `VYB-${s}`;
}

export function transactionId(): string {
  // [A3-9] Math.random() is predictable — ledger-row ids are derived from a
  // CSPRNG instead (same shape as before: time-ordered prefix + random tail).
  return `txn_${Date.now().toString(36)}${randomUUID()
    .replace(/-/g, "")
    .slice(0, 10)}`;
}

// ---------- shared primitives hoisted from route files [B17][A1-9] ----------

/** numeric query-param sanitizer — never trust Number(searchParam) directly */
export function intParam(
  sp: URLSearchParams,
  name: string,
  def: number,
  min: number,
  max: number
): number {
  const raw = sp.get(name);
  if (raw === null || raw.trim() === "") return def;
  const n = Number(raw);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** domain error carrying an HTTP status — routes map it via fail(e.message, e.status) */
export class BookingError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export class PayoutError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
