/**
 * IBAN encryption keys: a dedicated key is mandatory in production, the key
 * id travels with the ciphertext, and a rotated-out key still decrypts.
 */
import { afterEach, describe, expect, it } from "vitest";

import {
  decryptIban,
  encryptIban,
  isSealedWithCurrentKey,
} from "../modules/payouts/crypto";

const IBAN = "SA0380000000608010167519";
const KEY_A = "a".repeat(40);
const KEY_B = "b".repeat(40);
const NAMES = [
  "NODE_ENV",
  "PAYOUT_ENCRYPTION_KEY",
  "PAYOUT_ENCRYPTION_KEY_PREVIOUS",
  "BETTER_AUTH_SECRET",
] as const;
const original = Object.fromEntries(
  NAMES.map((name) => [name, process.env[name]]),
);

const setEnv = (values: Partial<Record<(typeof NAMES)[number], string>>) => {
  for (const name of NAMES) {
    const value = values[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
};

afterEach(() => {
  setEnv(original as Record<(typeof NAMES)[number], string>);
});

describe("payout IBAN encryption", () => {
  it("fails closed in production without a dedicated key", () => {
    /* The auth secret is never borrowed there, and a short key is no key. */
    for (const key of [undefined, "too-short"]) {
      setEnv({
        NODE_ENV: "production",
        BETTER_AUTH_SECRET: "x".repeat(64),
        PAYOUT_ENCRYPTION_KEY: key,
      });
      expect(() => encryptIban(IBAN)).toThrow(
        expect.objectContaining({ code: "host:error.payoutUnavailable" }),
      );
    }

    setEnv({ NODE_ENV: "production", PAYOUT_ENCRYPTION_KEY: KEY_A });
    expect(decryptIban(encryptIban(IBAN))).toBe(IBAN);
  });

  it("stores the key id and keeps decrypting after a rotation", () => {
    setEnv({ NODE_ENV: "production", PAYOUT_ENCRYPTION_KEY: KEY_A });
    const sealedWithA = encryptIban(IBAN);
    expect(sealedWithA.split(".")).toHaveLength(5);
    expect(sealedWithA).not.toContain(IBAN);
    /* Random nonce: the same IBAN never encrypts to the same text. */
    expect(encryptIban(IBAN)).not.toBe(sealedWithA);

    /* Rotate: B is current, A is kept as the previous key. */
    setEnv({
      NODE_ENV: "production",
      PAYOUT_ENCRYPTION_KEY: KEY_B,
      PAYOUT_ENCRYPTION_KEY_PREVIOUS: KEY_A,
    });
    expect(decryptIban(sealedWithA)).toBe(IBAN);
    expect(isSealedWithCurrentKey(sealedWithA)).toBe(false);
    const sealedWithB = encryptIban(IBAN);
    expect(isSealedWithCurrentKey(sealedWithB)).toBe(true);
    expect(sealedWithB.split(".")[1]).not.toBe(sealedWithA.split(".")[1]);

    /* The old key is dropped before re-encryption: refused, not garbage. */
    setEnv({ NODE_ENV: "production", PAYOUT_ENCRYPTION_KEY: KEY_B });
    expect(() => decryptIban(sealedWithA)).toThrow(
      expect.objectContaining({ code: "host:error.payoutUnavailable" }),
    );
    expect(decryptIban(sealedWithB)).toBe(IBAN);
  });

  it("moving from the development fallback to a dedicated key keeps old rows readable", () => {
    setEnv({
      NODE_ENV: "development",
      BETTER_AUTH_SECRET: "dev-secret-dev-secret",
    });
    const sealedInDev = encryptIban(IBAN);

    setEnv({
      NODE_ENV: "development",
      BETTER_AUTH_SECRET: "dev-secret-dev-secret",
      PAYOUT_ENCRYPTION_KEY: KEY_A,
    });
    expect(decryptIban(sealedInDev)).toBe(IBAN);
    expect(isSealedWithCurrentKey(encryptIban(IBAN))).toBe(true);
    /* A tampered value never decrypts. */
    const parts = sealedInDev.split(".");
    parts[4] = `${parts[4]?.slice(0, -2)}AA`;
    expect(() => decryptIban(parts.join("."))).toThrow(/authenticate/);
  });
});
