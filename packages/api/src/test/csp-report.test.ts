/**
 * `POST /api/csp-report`: both report formats, one sanitized log line per
 * violation (no query strings, samples or policies), a body cap, in-memory
 * rate limits, and no database at all. Never weaken these.
 */
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const warn = vi.hoisted(() => vi.fn<(message: string) => void>());

vi.mock("@workspace/shared/logger", () => ({
  logger: {
    warn,
    info: vi.fn<() => void>(),
    error: vi.fn<() => void>(),
    debug: vi.fn<() => void>(),
  },
}));
/* No database writes (or reads): importing it at all fails this file. */
vi.mock("@workspace/db/server", () => {
  throw new Error("the CSP report endpoint must not touch the database");
});

/* CI has no .env: the client-IP helper reads the validated auth env. */
/* …and the platform header names the client (per-client buckets). */
Object.assign(process.env, {
  SKIP_ENV_VALIDATION: "1",
  TRUST_PROXY: "vercel",
});

const { cspReportRouter, CSP_REPORT_LIMITS, resetCspReportLimits } =
  await import("../modules/csp/router");

const app = new Hono().basePath("/api").route("/csp-report", cspReportRouter);

const post = (body: string, contentType: string, ip?: string) =>
  app.request("/api/csp-report", {
    method: "POST",
    headers: {
      "content-type": contentType,
      ...(ip ? { "x-real-ip": ip } : {}),
    },
    body,
  });

const legacy = {
  "csp-report": {
    "document-uri": "https://vybe.sa/ar/trips/abc?token=secret#x",
    referrer: "https://evil.example/?email=a@b.c",
    "violated-directive": "script-src-elem",
    "effective-directive": "script-src-elem",
    "original-policy": "default-src 'self'; script-src 'nonce-abc'",
    disposition: "enforce",
    "blocked-uri": "https://user:pass@cdn.evil.example/x.js?session=123",
    "line-number": 12,
    "column-number": 4,
    "source-file": "https://vybe.sa/_next/static/chunks/app.js?v=1",
    "status-code": 200,
    "script-sample": "alert(document.cookie)",
  },
};

/** One `reports+json` entry (Reporting API shape). */
const entry = (blockedURL: string) => ({
  type: "csp-violation",
  age: 10,
  url: "https://vybe.sa/en?q=1",
  user_agent: "Mozilla/5.0",
  body: {
    documentURL: "https://vybe.sa/en/experiences?q=private",
    blockedURL,
    effectiveDirective: "img-src",
    originalPolicy: "img-src 'self'",
    disposition: "report",
    sample: "",
    lineNumber: 0,
    columnNumber: 0,
  },
});

/** The JSON of the n-th logged line (one line per violation, no newlines). */
const logged = (n: number): unknown => {
  const line = warn.mock.calls[n]?.[0] ?? "";
  expect(line).toMatch(/^csp violation \{.*\}$/);
  expect(line).not.toContain("\n");
  return JSON.parse(line.slice("csp violation ".length));
};

beforeEach(() => {
  warn.mockClear();
  resetCspReportLimits();
});

describe("CSP report endpoint", () => {
  it("logs one compact, sanitized line for an application/csp-report body", async () => {
    const response = await post(
      JSON.stringify(legacy),
      "application/csp-report",
    );
    expect(response.status).toBe(204);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(logged(0)).toEqual({
      directive: "script-src-elem",
      blocked: "https://cdn.evil.example/x.js",
      document: "https://vybe.sa/ar/trips/abc",
      source: "https://vybe.sa/_next/static/chunks/app.js",
      line: 12,
      column: 4,
      disposition: "enforce",
    });

    const everything = JSON.stringify(warn.mock.calls);
    for (const secret of [
      "token=secret",
      "session=123",
      "user:pass",
      "email=",
      "document.cookie",
      "nonce-abc",
    ]) {
      expect(everything).not.toContain(secret);
    }
  });

  it("accepts application/reports+json batches (csp-violation entries only, capped)", async () => {
    const batch = [
      entry("inline"),
      entry("data:image/png;base64,AAAA"),
      { type: "deprecation", body: { id: "x" } },
      ...Array.from({ length: 20 }, () => entry("https://img.example/a.png")),
    ];

    const response = await post(
      JSON.stringify(batch),
      "application/reports+json",
    );
    expect(response.status).toBe(204);
    expect(warn).toHaveBeenCalledTimes(10);
    expect(logged(0)).toMatchObject({
      directive: "img-src",
      blocked: "inline",
      document: "https://vybe.sa/en/experiences",
      disposition: "report",
    });
    expect(logged(1)).toMatchObject({ blocked: "data" });
  });

  it("refuses other content types, malformed JSON and oversized bodies", async () => {
    expect(
      (await post(JSON.stringify(legacy), "application/json")).status,
    ).toBe(415);
    expect((await post("{not json", "application/csp-report")).status).toBe(
      400,
    );
    const huge = JSON.stringify({
      "csp-report": { "document-uri": "x".repeat(20_000) },
    });
    expect((await post(huge, "application/csp-report")).status).toBe(413);
    expect(warn).not.toHaveBeenCalled();
  });

  it("rate-limits per client in memory", async () => {
    for (let i = 0; i < CSP_REPORT_LIMITS.perIp; i += 1) {
      expect(
        (await post(JSON.stringify(legacy), "application/csp-report")).status,
      ).toBe(204);
    }
    const limited = await post(
      JSON.stringify(legacy),
      "application/csp-report",
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("60");
    expect(warn).toHaveBeenCalledTimes(CSP_REPORT_LIMITS.perIp);
  });

  it("checks the client's bucket before the shared one, and both before the body (review P2)", async () => {
    const noisy = "203.0.113.7";
    const body = JSON.stringify(legacy);
    for (let i = 0; i < CSP_REPORT_LIMITS.perInstance + 5; i += 1) {
      await post(body, "application/csp-report", noisy);
    }
    /* The noisy client is blocked, even for a body that is too big to read… */
    const huge = JSON.stringify({ "csp-report": { x: "y".repeat(20_000) } });
    expect((await post(huge, "application/csp-report", noisy)).status).toBe(
      429,
    );
    /* …and it did not use up the instance quota: another client still reports. */
    expect(
      (await post(body, "application/csp-report", "198.51.100.9")).status,
    ).toBe(204);
  });
});
