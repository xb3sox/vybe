import { describe, expect, it } from "vitest";

import {
  analyticsOrigins,
  buildCsp,
  createNonce,
  CSP_REPORT_GROUP,
  CSP_REPORT_PATH,
  reportingEndpoints,
  storageOrigins,
} from "../csp";
import { securityHeaders } from "../security-headers";

const directives = (csp: string) =>
  new Map(
    csp.split("; ").map((directive) => {
      const [name = "", ...values] = directive.split(" ");
      return [name, values];
    }),
  );

describe("content security policy", () => {
  it("allows scripts only by nonce + strict-dynamic in production", () => {
    const csp = directives(buildCsp({ nonce: "abc123", isDev: false }));
    const scripts = csp.get("script-src") ?? [];

    expect(scripts).toContain("'nonce-abc123'");
    expect(scripts).toContain("'strict-dynamic'");
    expect(scripts).not.toContain("'unsafe-inline'");
    expect(scripts).not.toContain("'unsafe-eval'");
  });

  it("only adds unsafe-eval in development", () => {
    const csp = directives(buildCsp({ nonce: "n", isDev: true }));

    expect(csp.get("script-src")).toContain("'unsafe-eval'");
  });

  it("sends violation reports to the CSP report endpoint (report-uri and report-to)", () => {
    const csp = directives(buildCsp({ nonce: "n", isDev: false }));

    expect(csp.get("report-uri")).toEqual([CSP_REPORT_PATH]);
    expect(csp.get("report-to")).toEqual([CSP_REPORT_GROUP]);
    expect(reportingEndpoints("https://vybe.sa")).toBe(
      `${CSP_REPORT_GROUP}="https://vybe.sa/api/csp-report"`,
    );
    expect(reportingEndpoints("http://localhost:3202/")).toBe(
      `${CSP_REPORT_GROUP}="http://localhost:3202/api/csp-report"`,
    );
  });

  it("locks framing, base, forms and plugins", () => {
    const csp = directives(buildCsp({ nonce: "n", isDev: false }));

    expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
    expect(csp.get("base-uri")).toEqual(["'self'"]);
    expect(csp.get("form-action")).toEqual(["'self'"]);
    expect(csp.get("object-src")).toEqual(["'none'"]);
    expect(csp.get("font-src")).toEqual(["'self'"]);
    expect(csp.get("default-src")).toEqual(["'self'"]);
  });

  it("never allows any https image or connect host by default", () => {
    const csp = directives(buildCsp({ nonce: "n", isDev: false }));

    expect(csp.get("img-src")).toEqual(["'self'", "data:", "blob:"]);
    expect(csp.get("connect-src")).toEqual(["'self'"]);
  });

  it("adds the storage and analytics origins only when configured", () => {
    const csp = directives(
      buildCsp({
        nonce: "n",
        isDev: false,
        imageOrigins: storageOrigins("https://s3.example.com", "vybe"),
        connectOrigins: analyticsOrigins("https://eu.i.posthog.com", "phc_x"),
        upgradeInsecureRequests: true,
      }),
    );

    expect(csp.get("img-src")).toEqual([
      "'self'",
      "data:",
      "blob:",
      "https://s3.example.com",
      "https://vybe.s3.example.com",
    ]);
    expect(csp.get("connect-src")).toEqual([
      "'self'",
      "https://eu.i.posthog.com",
      "https://eu-assets.i.posthog.com",
    ]);
    expect(csp.has("upgrade-insecure-requests")).toBe(true);
    expect(analyticsOrigins("https://eu.i.posthog.com", undefined)).toEqual([]);
    expect(storageOrigins("not a url")).toEqual([]);
  });

  it("creates a fresh, unguessable nonce per call", () => {
    const nonces = new Set(Array.from({ length: 50 }, createNonce));

    expect(nonces.size).toBe(50);
    for (const nonce of nonces) expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });
});

const asMap = (isProduction: boolean) =>
  new Map(securityHeaders(isProduction).map(({ key, value }) => [key, value]));

describe("security headers", () => {
  it("sends nosniff, referrer, frame and permissions policies everywhere", () => {
    const headers = asMap(false);

    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(headers.get("X-Frame-Options")).toBe("DENY");
    expect(headers.get("Permissions-Policy")).toContain("camera=()");
  });

  it("sends HSTS in production only", () => {
    expect(asMap(false).has("Strict-Transport-Security")).toBe(false);
    expect(asMap(true).get("Strict-Transport-Security")).toMatch(
      /max-age=\d{8,}; includeSubDomains/,
    );
  });
});
