import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Reads a Better Auth cookie by its EXACT name (`vybe.<name>`, or the
 * `__Secure-` variant) and returns its value only when the HMAC signature
 * made with the auth secret is valid. Rate-limit identities come from here, so
 * a client cannot mint a fresh bucket by inventing cookie values.
 */
export const verifiedCookie = (
  headers: Headers,
  name: string,
  secret: string,
): string | null => {
  const wanted = new Set([`vybe.${name}`, `__Secure-vybe.${name}`]);
  const raw = (headers.get("cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => wanted.has(part.slice(0, part.indexOf("="))));
  if (!raw || !secret) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(raw.slice(raw.indexOf("=") + 1));
  } catch {
    return null;
  }

  const dot = decoded.lastIndexOf(".");
  if (dot <= 0) return null;
  const value = decoded.slice(0, dot);
  const signature = Buffer.from(decoded.slice(dot + 1), "base64");
  const expected = createHmac("sha256", secret).update(value).digest();

  return signature.length === expected.length &&
    timingSafeEqual(signature, expected)
    ? value
    : null;
};
