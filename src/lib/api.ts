"use client";

import type { ApiEnvelope } from "./types";

const DEFAULT_TIMEOUT_MS = 15_000;

// guard so parallel/looping failures don't re-trigger the auth handler endlessly
// (AuthModal's own calls hit /api/auth/* → excluded below, so login/logout/refresh
// can never recurse through here)
let unauthorizedHandling = false;

function reportAuthFailure(status: number, message: string) {
  if (unauthorizedHandling) return;
  unauthorizedHandling = true;
  // deferred import breaks the api ↔ store module cycle (store imports api at
  // module scope); both sides only consume each other at call time
  void import("./store")
    .then(({ useVybe }) => {
      if (status === 401) {
        useVybe.getState().handleUnauthorized();
      } else if (/suspended/i.test(message)) {
        useVybe.getState().handleForbidden();
      }
    })
    .finally(() => {
      unauthorizedHandling = false;
    });
}

export async function api<T>(
  path: string,
  options: RequestInit & { json?: unknown } = {}
): Promise<T> {
  return (await apiRaw<T>(path, options)).data;
}

// ---------- [A5-M8/R65] browser HTTP-cache coordination for anonymous GETs ----------
// The verified-anonymous public GET routes now send Cache-Control: public on
// their 200s (see meta/experiences/reviews-recent routes), but this fetch layer
// previously forced no-store on EVERY call, so browsers never honored those
// headers. Exact-path allowlist (query string stripped; /api/experiences keeps
// the hostId carve-out below) — anything not listed stays no-store, and the
// personalized `?hostId=` shape is excluded even though the bare path is
// listed (own/admin listing views embed non-APPROVED statuses).
// QA4-2 effect (honest scope, R65-N1): Discover view-switch remount refetches
// of these paths now replay from the browser HTTP cache within the server
// max-age — the grid, meta, reviews feed and navbar suggestions benefit; the
// time-windowed rails ("today"/"weekend" — their dateFrom=<now> URL is fresh
// every mount, so the cache key never repeats) and the personalized
// recommendations/communities GETs still hit the network by design. Caching
// stays transparent to callers (same envelope, same Response), so no
// view/store code had to change.
const PUBLIC_CACHEABLE_GET_PATHS = new Set([
  "/api/meta", // global aggregates, zero session reads (public, max-age=30+SWR)
  "/api/experiences", // anonymous browse branch only (hostId carved out)
  "/api/reviews/recent", // PII-whitelisted public feed, zero session reads
]);

/**
 * Pure matcher (no fetch): true only for GET (no explicit method or "GET") on
 * the verified anonymous allowlist, with the /api/experiences?hostId=
 * personalization carve-out. Exported for tests/future lanes.
 */
export function isPublicCacheableGet(path: string, method?: string): boolean {
  const m = (method ?? "GET").toUpperCase();
  if (m !== "GET") return false;
  const q = path.indexOf("?");
  const bare = q === -1 ? path : path.slice(0, q);
  if (!PUBLIC_CACHEABLE_GET_PATHS.has(bare)) return false;
  // hostId= personalizes the experiences list (own/admin see every status) —
  // never let the browser cache that shape.
  if (bare === "/api/experiences" && /[?&]hostId=/.test(path)) return false;
  return true;
}

// [R23-A7] same envelope handling as api(), but also hands back the Response
// so callers can read metadata headers (e.g. X-Total-Count on /api/experiences).
// [A5-M8/R65] for allowlisted public GETs the Response may be a browser HTTP-
// cache replay: its headers (X-Total-Count included) and body are the ones
// served at cache time — up to max-age=60 stale, and byte-identical across
// users (that is what makes the path allowlist-safe).
export async function apiRaw<T>(
  path: string,
  options: RequestInit & { json?: unknown } = {}
): Promise<{ data: T; res: Response }> {
  const { json, ...rest } = options;
  // [A5-M8/R65] allowlisted anonymous GETs switch fetch to cache:"default" so
  // the browser honors the server's Cache-Control (public, max-age=...);
  // every other call keeps the previous unconditional no-store.
  const httpCache = isPublicCacheableGet(path, rest.method);
  let res: Response;
  try {
    res = await fetch(path, {
      ...rest,
      headers: {
        ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(rest.headers || {}),
      },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      cache: httpCache ? "default" : "no-store",
      // hard timeout on every call unless the caller supplies its own signal
      signal: rest.signal ?? AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
  } catch (e) {
    if (!rest.signal && e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new Error("Request timed out, please try again");
    }
    throw e instanceof Error ? e : new Error("Network error, please try again");
  }

  const text = await res.text();
  let payload: ApiEnvelope<T> | null = null;
  if (text) {
    try {
      payload = JSON.parse(text) as ApiEnvelope<T>;
    } catch {
      payload = null; // non-JSON body
    }
  }

  // centralized session-recovery (J1-3): 401 → expired/revoked session; 403 with
  // "suspended" → suspended account. Auth paths are excluded (their callers
  // already handle their own errors and re-running them would loop).
  const isAuthPath = path.startsWith("/api/auth/");
  if (!isAuthPath && (res.status === 401 || res.status === 403)) {
    reportAuthFailure(res.status, payload?.error ?? "");
  }

  // non-JSON (or empty) response body → surface the status
  if (!payload) throw new Error(`Server error (${res.status})`);
  if (!payload.ok) throw new Error(payload.error || `Server error (${res.status})`);
  return { data: payload.data as T, res };
}

export const get = <T,>(path: string) => api<T>(path);
export const post = <T,>(path: string, json?: unknown) =>
  api<T>(path, { method: "POST", json });
export const patch = <T,>(path: string, json?: unknown) =>
  api<T>(path, { method: "PATCH", json });
export const del = <T,>(path: string) => api<T>(path, { method: "DELETE" });
