/**
 * CSP violation reports → one compact, sanitized log line each.
 *
 * Accepts both wire formats browsers send:
 * - `application/csp-report`   `{ "csp-report": { "violated-directive", "blocked-uri", … } }` (report-uri)
 * - `application/reports+json` `[{ "type": "csp-violation", "body": { "effectiveDirective", "blockedURL", … } }]` (report-to)
 *
 * Kept: the directive, where it happened and what was blocked, as
 * `origin + path` only (no query string, no fragment, no credentials), plus
 * line/column. Dropped: script samples, referrers, policies, user agents and
 * anything else a page could carry user data in. Nothing is stored.
 */
const MAX_FIELD = 200;
/** One `reports+json` batch can hold several reports; the rest are ignored. */
export const MAX_REPORTS_PER_REQUEST = 10;
/** Keywords browsers put in `blocked-uri` instead of a URL. */
const KEYWORDS = new Set([
  "inline",
  "eval",
  "wasm-eval",
  "self",
  "data",
  "blob",
  "trusted-types-policy",
  "trusted-types-sink",
]);

export interface CspViolation {
  directive: string;
  blocked: string;
  document: string;
  source: string;
  line: number | null;
  column: number | null;
  disposition: string;
}

const clip = (value: string) => value.slice(0, MAX_FIELD);

const textOf = (value: unknown) => (typeof value === "string" ? value : "");

const numberOf = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;

/** A directive name only (`script-src-elem`), never the policy text. */
const directiveOf = (value: unknown) => {
  const [name] = textOf(value).trim().split(/\s+/);
  return name && /^[a-z-]{1,40}$/.test(name) ? name : "unknown";
};

/** `origin + path` for a URL, the keyword for `inline` / `eval` / …, else "other". */
export const sanitizeLocation = (value: unknown) => {
  const text = textOf(value).trim();
  if (!text) return "";
  if (KEYWORDS.has(text)) return text;

  try {
    const url = new URL(text);
    if (url.protocol === "http:" || url.protocol === "https:") {
      return clip(`${url.origin}${url.pathname}`);
    }
    /* data:, blob:, chrome-extension:, … — the scheme says enough. */
    return clip(url.protocol.replace(/:$/, ""));
  } catch {
    return "other";
  }
};

const fromLegacy = (report: Record<string, unknown>): CspViolation => ({
  directive: directiveOf(
    report["effective-directive"] ?? report["violated-directive"],
  ),
  blocked: sanitizeLocation(report["blocked-uri"]),
  document: sanitizeLocation(report["document-uri"]),
  source: sanitizeLocation(report["source-file"]),
  line: numberOf(report["line-number"]),
  column: numberOf(report["column-number"]),
  disposition: textOf(report.disposition) === "report" ? "report" : "enforce",
});

const fromReportingApi = (body: Record<string, unknown>): CspViolation => ({
  directive: directiveOf(body.effectiveDirective),
  blocked: sanitizeLocation(body.blockedURL),
  document: sanitizeLocation(body.documentURL),
  source: sanitizeLocation(body.sourceFile),
  line: numberOf(body.lineNumber),
  column: numberOf(body.columnNumber),
  disposition: textOf(body.disposition) === "report" ? "report" : "enforce",
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The violations in a request body (either format); anything else is []. */
export const parseCspReports = (
  contentType: string,
  payload: unknown,
): CspViolation[] => {
  if (contentType === "application/csp-report") {
    const report = isRecord(payload) ? payload["csp-report"] : null;
    return isRecord(report) ? [fromLegacy(report)] : [];
  }

  if (contentType === "application/reports+json") {
    if (!Array.isArray(payload)) return [];
    return payload
      .map((entry: unknown) =>
        isRecord(entry) && entry.type === "csp-violation" ? entry.body : null,
      )
      .filter(isRecord)
      .slice(0, MAX_REPORTS_PER_REQUEST)
      .map(fromReportingApi);
  }

  return [];
};
