/**
 * Saudi IBAN rules. Pure and client-safe (the form validates with the same
 * code as the server). An IBAN is never logged and never sent back in full.
 */

/** SA + 2 check digits + 2-digit bank code + 18-character account = 24. */
const SAUDI_IBAN = /^SA\d{22}$/;

export const normalizeIban = (value: string) =>
  value.replaceAll(/[\s-]/g, "").toUpperCase();

/** ISO 13616 mod-97 check, computed in chunks (no BigInt needed). */
const mod97 = (iban: string) => {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const char of rearranged) {
    const value = /\d/.test(char)
      ? char
      : String(char.codePointAt(0)! - 55); /* A = 10 … Z = 35 */
    for (const digit of value) {
      remainder = (remainder * 10 + Number(digit)) % 97;
    }
  }
  return remainder;
};

export const isSaudiIban = (value: string) => {
  const iban = normalizeIban(value);
  return SAUDI_IBAN.test(iban) && mod97(iban) === 1;
};

/** Display-safe label: "SA•• •••• •••• •••• •••• 1234". */
export const maskIban = (last4: string) => `SA•• •••• •••• •••• •••• ${last4}`;
