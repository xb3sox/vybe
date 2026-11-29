import * as z from "zod";

/** Anything that looks like an HTML tag: user text is plain text only. */
const MARKUP = /<\/?[a-z!][^>]*>/i;

/* Control characters except tab (9) and newline (10), plus bidi overrides (0x202A-0x202E, 0x2066-0x2069). */
const isStripped = (char: string) => {
  const code = char.charCodeAt(0);
  return (
    (code < 32 && code !== 9 && code !== 10) ||
    code === 127 ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
};

/** Trims, normalizes and strips control / bidi-override characters; keeps line breaks. */
export const cleanText = (value: string) =>
  Array.from(value.normalize("NFC").replace(/\r\n?/g, "\n"))
    .filter((char) => !isStripped(char))
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Zod field for user-written plain text (no markup), with a length range in characters. */
export const plainText = (min: number, max: number) =>
  z
    .string()
    .max(max * 4)
    .transform(cleanText)
    .pipe(
      z
        .string()
        .min(min)
        .max(max)
        .refine((value) => !MARKUP.test(value)),
    );

/** Optional variant: empty input becomes `undefined`. */
export const optionalPlainText = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform(cleanText)
    .pipe(
      z
        .string()
        .max(max)
        .refine((value) => !MARKUP.test(value)),
    )
    .transform((value) => value || undefined)
    .optional();
