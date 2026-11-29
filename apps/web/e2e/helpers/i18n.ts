import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { E2eLocale } from "./app";

const translationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../packages/i18n/src/translations",
);

const cache = new Map<string, Record<string, unknown>>();

const load = (locale: E2eLocale, ns: string) => {
  const file = path.join(translationsDir, locale, `${ns}.json`);
  const hit = cache.get(file);
  if (hit) return hit;
  const data = JSON.parse(readFileSync(file, "utf8")) as Record<
    string,
    unknown
  >;
  cache.set(file, data);
  return data;
};

const raw = (locale: E2eLocale, key: string) => {
  const [ns = "", ...rest] = key.split(":");
  let node: unknown = load(locale, ns);
  for (const part of rest.join(":").split(".")) {
    node = (node as Record<string, unknown> | undefined)?.[part];
  }
  if (typeof node !== "string") {
    throw new TypeError(`Missing translation ${locale}/${key}`);
  }
  return node;
};

/** The shipped copy for `ns:path.to.key`, so tests follow the product text instead of duplicating it. */
export const t = (
  locale: E2eLocale,
  key: string,
  vars: Record<string, string | number> = {},
) =>
  raw(locale, key).replaceAll(/\{\{(\w+)\}\}/g, (_, name: string) =>
    String(vars[name] ?? ""),
  );

/* eslint-disable-next-line unicorn/better-regex -- the class lists every regex metacharacter on purpose */
const escapeRegExp = (value: string) =>
  value.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`);

/** A pattern for copy with variables (`{{amount}}`, `{{count}}`): the variables match anything. */
export const tPattern = (locale: E2eLocale, key: string) =>
  new RegExp(
    `^${raw(locale, key)
      .split(/\{\{\w+\}\}/)
      .map(escapeRegExp)
      .join(".+")}$`,
  );
