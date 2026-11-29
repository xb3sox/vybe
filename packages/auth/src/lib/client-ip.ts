import { isIP } from "node:net";

import { env } from "../env";

/**
 * Trusted client IP. Only ONE header is ever read, and only when `TRUST_PROXY`
 * names it: a client can send any `X-Forwarded-For` it likes, so an untrusted
 * header must never decide whose rate-limit bucket a request lands in.
 */
const ALIASES: Record<string, string> = {
  vercel: "x-real-ip",
  cloudflare: "cf-connecting-ip",
};

export const trustedIpHeader = (trust = env.TRUST_PROXY): string | null => {
  const value = trust?.trim().toLowerCase();
  if (!value || value === "0" || value === "false" || value === "none") {
    return null;
  }

  return ALIASES[value] ?? value;
};

/**
 * Validates and normalises an address: IPv4-mapped IPv6 becomes IPv4, IPv6 is
 * cut to its /64 (one subscriber usually owns the whole /64). Anything that is
 * not an IP address is rejected.
 */
export const normalizeIp = (raw: string | null | undefined): string | null => {
  const candidate = raw
    ?.trim()
    .replace(/^\[|\]$/g, "")
    .toLowerCase();
  if (!candidate) return null;

  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(candidate)?.[1];
  if (mapped && isIP(mapped) === 4) return mapped;

  const version = isIP(candidate);
  if (version === 4) return candidate;
  if (version !== 6) return null;

  const [head = "", tail = ""] = candidate.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = candidate.includes("::")
    ? [
        ...left,
        ...Array<string>(8 - left.length - right.length).fill("0"),
        ...right,
      ]
    : left;

  return `${groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group || "0", 16).toString(16))
    .join(":")}::/64`;
};

/** The client IP from the one trusted header, or `null` when none is trusted or valid. */
export const getClientIp = (
  headers: Headers,
  trust = env.TRUST_PROXY,
): string | null => {
  const header = trustedIpHeader(trust);
  if (!header) return null;

  const value = headers.get(header);
  if (!value) return null;

  /* A proxy APPENDS to X-Forwarded-For: only its own (right-most) entry is trustworthy. */
  const entry = header === "x-forwarded-for" ? value.split(",").at(-1) : value;

  return normalizeIp(entry);
};
