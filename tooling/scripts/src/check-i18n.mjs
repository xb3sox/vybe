/**
 * i18n gate: every English key must exist in Arabic (and vice versa), per
 * namespace file in packages/i18n/src/translations/{en,ar}.
 *
 * `PARTIAL` lists kit namespaces whose Arabic file may be a subset (surfaces
 * Vybe does not ship). Never add a Vybe feature namespace to it.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(import.meta.url), "../../../..");
const DIR = join(ROOT, "packages/i18n/src/translations");
/** billing + organization have no Arabic file (ar re-exports en); marketing ar is a subset. */
const PARTIAL = new Set(["billing", "organization", "marketing"]);

/**
 * @param {unknown} value
 * @param {string} [prefix]
 * @returns {string[]}
 */
const flatten = (value, prefix = "") =>
  value !== null && typeof value === "object"
    ? Object.entries(value).flatMap(([key, child]) =>
        flatten(child, prefix ? `${prefix}.${key}` : key),
      )
    : [prefix];

/**
 * @param {string} locale
 * @param {string} file
 * @returns {Set<string> | null}
 */
const read = (locale, file) => {
  const path = join(DIR, locale, file);
  return existsSync(path)
    ? new Set(flatten(JSON.parse(readFileSync(path, "utf8"))))
    : null;
};

/** @type {string[]} */
const problems = [];
const files = readdirSync(join(DIR, "en")).filter((f) => f.endsWith(".json"));

for (const file of files) {
  const namespace = file.replace(/\.json$/, "");
  const en = read("en", file);
  const ar = read("ar", file);

  if (!ar) {
    if (!PARTIAL.has(namespace)) problems.push(`ar/${file} is missing`);
    continue;
  }

  for (const key of ar) {
    if (!en.has(key)) problems.push(`${namespace}: "${key}" exists in ar only`);
  }

  if (PARTIAL.has(namespace)) continue;

  for (const key of en) {
    if (!ar.has(key)) problems.push(`${namespace}: "${key}" is missing in ar`);
  }
}

for (const file of readdirSync(join(DIR, "ar")).filter((f) =>
  f.endsWith(".json"),
)) {
  if (!files.includes(file)) problems.push(`en/${file} is missing`);
}

if (problems.length > 0) {
  console.error(`i18n check failed (${problems.length}):\n`);
  console.error(problems.join("\n"));
  process.exit(1);
}

console.log(`i18n check passed: ${files.length} namespaces in sync (ar ⇄ en).`);
