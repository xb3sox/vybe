/**
 * IBANs at rest: AES-256-GCM, a random nonce per value, and the id of the key
 * that sealed it stored next to the ciphertext:
 *
 *   v2.<key id>.<nonce>.<auth tag>.<ciphertext>          (base64url parts)
 *
 * Keys
 * - `PAYOUT_ENCRYPTION_KEY` — the current key. REQUIRED in production (at
 *   least 32 characters): without it nothing is encrypted or decrypted there.
 * - `PAYOUT_ENCRYPTION_KEY_PREVIOUS` — optional; still decrypts rows sealed
 *   before a rotation, until they are re-encrypted.
 * - Outside production only, a key derived from the auth secret stands in
 *   when no dedicated key is set, so development needs no extra setup.
 *
 * Plain IBANs exist only in memory, never in logs or error messages.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

import { HttpStatusCode, NodeEnv } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

const VERSION = "v2";
export const MIN_PAYOUT_KEY_LENGTH = 32;
const MIN_DEV_SECRET_LENGTH = 16;

interface Key {
  id: string;
  bytes: Buffer;
}

/* Read lazily (not through the validated env) so tests and scripts can set them. */
// eslint-disable-next-line no-restricted-properties
const readEnv = (name: string) => process.env[name]?.trim() ?? "";

const unavailable = () =>
  new HttpException(HttpStatusCode.SERVICE_UNAVAILABLE, {
    code: "host:error.payoutUnavailable",
  });

const toKey = (secret: string): Key => {
  const bytes = createHash("sha256")
    .update(`vybe:payout-iban:${secret}`)
    .digest();
  /* Public, stable fingerprint of the key: tells which key sealed a row. */
  const id = createHash("sha256").update(bytes).digest("hex").slice(0, 12);

  return { id, bytes };
};

/** The key that seals new values, then every key that may still open old ones. */
const keys = (): { current: Key; all: Key[] } => {
  const isProduction = readEnv("NODE_ENV") === NodeEnv.PRODUCTION;
  const dedicated = [
    readEnv("PAYOUT_ENCRYPTION_KEY"),
    readEnv("PAYOUT_ENCRYPTION_KEY_PREVIOUS"),
  ].map((secret) => (secret.length >= MIN_PAYOUT_KEY_LENGTH ? secret : ""));
  const authSecret = readEnv("BETTER_AUTH_SECRET");
  const fallback =
    !isProduction && authSecret.length >= MIN_DEV_SECRET_LENGTH
      ? authSecret
      : "";

  const secrets = [...dedicated, fallback].filter(Boolean);
  const [first] = secrets;
  /* Fail closed: production never runs on a missing, short or borrowed key. */
  if (!first || (isProduction && !dedicated[0])) throw unavailable();

  return { current: toKey(first), all: secrets.map(toKey) };
};

export const encryptIban = (iban: string) => {
  const { current } = keys();
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", current.bytes, nonce);
  const body = Buffer.concat([cipher.update(iban, "utf8"), cipher.final()]);

  return [
    VERSION,
    current.id,
    nonce.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    body.toString("base64url"),
  ].join(".");
};

export const decryptIban = (ciphertext: string) => {
  const [version, keyId, nonce, tag, body] = ciphertext.split(".");
  const key = keys().all.find((candidate) => candidate.id === keyId);
  if (version !== VERSION || !key || !nonce || !tag || !body) {
    /* Unknown format, or sealed with a key this deployment no longer has. */
    throw unavailable();
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    key.bytes,
    Buffer.from(nonce, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64url"));

  return Buffer.concat([
    decipher.update(Buffer.from(body, "base64url")),
    decipher.final(),
  ]).toString("utf8");
};

/** True when `ciphertext` was sealed with the current key (nothing to rotate). */
export const isSealedWithCurrentKey = (ciphertext: string) =>
  ciphertext.split(".")[1] === keys().current.id;
