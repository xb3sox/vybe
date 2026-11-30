/**
 * `POST /api/csp-report` — where browsers send CSP violations (`report-uri`
 * and `report-to` in the policy, `apps/web/src/lib/csp.ts`).
 *
 * No auth (browsers send no credentials), no database writes: each report
 * becomes one sanitized log line (`report.ts`). Bodies are capped, and the
 * endpoint is rate-limited IN MEMORY per client IP and per instance, so a
 * noisy page or a flood never reaches Postgres or floods the logs.
 */
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";

import { getClientIp } from "@workspace/auth/client-ip";
import { HttpStatusCode } from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { bodyLimit } from "../../body-limit";
import { parseCspReports } from "./report";

/** Plenty for one legacy report or a small `reports+json` batch. */
export const MAX_CSP_REPORT_BYTES = 16 * 1024;
export const CSP_REPORT_LIMITS = {
  /** Requests per client IP per window (no trusted IP: one shared key). */
  perIp: 20,
  /** Requests per server instance per window, whatever the IP. */
  perInstance: 300,
  windowMs: 60_000,
} as const;
/** Bounded memory: the window map is dropped if it ever grows past this. */
const MAX_TRACKED_IPS = 5_000;
const CONTENT_TYPES = new Set([
  "application/csp-report",
  "application/reports+json",
]);

const windows = new Map<string, { start: number; count: number }>();

const allow = (key: string, limit: number, now: number) => {
  const current = windows.get(key);
  if (!current || now - current.start >= CSP_REPORT_LIMITS.windowMs) {
    if (windows.size >= MAX_TRACKED_IPS) windows.clear();
    windows.set(key, { start: now, count: 1 });
    return true;
  }
  current.count += 1;
  return current.count <= limit;
};

/** Tests only: start from empty windows. */
export const resetCspReportLimits = () => windows.clear();

/**
 * Limits first, before the body is read: the client's own bucket, then the
 * instance's — a client that is already over its limit never spends the
 * shared quota, so one noisy IP cannot starve everyone else.
 */
const limitReports = createMiddleware(async (c, next) => {
  const now = Date.now();
  const ip = getClientIp(c.req.raw.headers) ?? "unknown";
  if (
    !allow(`ip:${ip}`, CSP_REPORT_LIMITS.perIp, now) ||
    !allow("*", CSP_REPORT_LIMITS.perInstance, now)
  ) {
    return c.body(null, HttpStatusCode.TOO_MANY_REQUESTS, {
      "Retry-After": String(CSP_REPORT_LIMITS.windowMs / 1000),
    });
  }
  return next();
});

export const cspReportRouter = new Hono().post(
  "/",
  limitReports,
  bodyLimit({
    maxSize: MAX_CSP_REPORT_BYTES,
    onError: (c) => c.body(null, HttpStatusCode.PAYLOAD_TOO_LARGE),
  }),
  async (c) => {
    const contentType = (c.req.header("content-type") ?? "")
      .split(";")[0]
      ?.trim()
      .toLowerCase();
    if (!contentType || !CONTENT_TYPES.has(contentType)) {
      return c.body(null, HttpStatusCode.UNSUPPORTED_MEDIA_TYPE);
    }

    let payload: unknown;
    try {
      payload = JSON.parse(await c.req.text());
    } catch {
      return c.body(null, HttpStatusCode.BAD_REQUEST);
    }

    for (const violation of parseCspReports(contentType, payload)) {
      /* One compact line per violation (the logger would pretty-print an object). */
      logger.warn(`csp violation ${JSON.stringify(violation)}`);
    }
    return c.body(null, HttpStatusCode.NO_CONTENT);
  },
);
