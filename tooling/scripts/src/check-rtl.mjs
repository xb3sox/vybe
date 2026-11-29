/**
 * RTL gate: fails when apps/web uses physical-direction Tailwind utilities.
 * Use logical ones instead so layouts mirror in Arabic:
 *
 *   ml-* → ms-*    mr-* → me-*    pl-* → ps-*    pr-* → pe-*
 *   left-* → start-*    right-* → end-*
 *   text-left → text-start    text-right → text-end
 *
 * Escape hatches (use sparingly, with a reason):
 *   - `left-1/2` / `right-1/2` are allowed: centring with translate-x is direction-neutral.
 *   - a line containing `rtl-ok` is skipped (e.g. `// rtl-ok: chart axis is always LTR`).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(import.meta.url), "../../../..");
const TARGET = join(ROOT, "apps/web/src");
const EXTENSIONS = [".ts", ".tsx", ".css", ".mdx"];

/** Optional variant chain (`md:`, `hover:`, `data-[x=y]:`), optional `!`/`-`, then the utility. */
const PHYSICAL =
  /(?<![\w/.[-])(?:[\w@[\]=&>.*()-]+:)*!?-?(?:(?:ml|mr|pl|pr|left|right)-[\w[\]./%()-]+|text-(?:left|right)(?![\w-]))/g;
const ALLOWED = /(?:^|:)!?-?(?:left|right)-1\/2$/;
const SKIP_MARKER = "rtl-ok";

/**
 * @param {string} dir
 * @returns {string[]}
 */
const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return EXTENSIONS.some((ext) => path.endsWith(ext)) ? [path] : [];
  });

/** @type {string[]} */
const violations = [];

for (const file of walk(TARGET)) {
  const lines = readFileSync(file, "utf8").split(/\r?\n/);

  lines.forEach((line, index) => {
    if (line.includes(SKIP_MARKER)) return;

    for (const match of line.matchAll(PHYSICAL)) {
      if (ALLOWED.test(match[0])) continue;

      violations.push(
        `${relative(ROOT, file).replaceAll("\\", "/")}:${index + 1}  ${match[0]}`,
      );
    }
  });
}

if (violations.length > 0) {
  console.error(
    `RTL check failed: ${violations.length} physical-direction utilit${violations.length === 1 ? "y" : "ies"} in apps/web.\n` +
      "Use logical utilities (ms/me/ps/pe/start/end/text-start/text-end).\n",
  );
  console.error(violations.join("\n"));
  process.exit(1);
}

console.log("RTL check passed: no physical-direction utilities in apps/web.");
