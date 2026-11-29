/**
 * IBANs at rest: AES-256-GCM with a random nonce per value. The key comes
 * from `PAYOUT_ENCRYPTION_KEY`, or is derived from the auth secret when that
 * is not set. Plain IBANs exist only in memory, never in logs or responses.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

const VERSION = "v1";

const key = () => {
  /* Read lazily so tests and scripts can set them. */
  /* eslint-disable no-restricted-properties, turbo/no-undeclared-env-vars */
  const secret =
    process.env.PAYOUT_ENCRYPTION_KEY ?? process.env.BETTER_AUTH_SECRET ?? "";
  /* eslint-enable no-restricted-properties, turbo/no-undeclared-env-vars */
  if (secret.length < 16) {
    throw new HttpException(HttpStatusCode.SERVICE_UNAVAILABLE, {
      code: "host:error.storageUnavailable",
    });
  }

  return createHash("sha256").update(`vybe:payout-iban:${secret}`).digest();
};

export const encryptIban = (iban: string) => {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  const body = Buffer.concat([cipher.update(iban, "utf8"), cipher.final()]);

  return [VERSION, nonce, cipher.getAuthTag(), body]
    .map((part) =>
      typeof part === "string" ? part : part.toString("base64url"),
    )
    .join(".");
};

export const decryptIban = (ciphertext: string) => {
  const [version, nonce, tag, body] = ciphertext.split(".");
  if (version !== VERSION || !nonce || !tag || !body) {
    throw new Error("unknown payout destination format");
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    key(),
    Buffer.from(nonce, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64url"));

  return Buffer.concat([
    decipher.update(Buffer.from(body, "base64url")),
    decipher.final(),
  ]).toString("utf8");
};
