import { AxeBuilder } from "@axe-core/playwright";
import { expect } from "@playwright/test";

import type { Page } from "@playwright/test";

const BLOCKING = new Set(["serious", "critical"]);

/** Serious and critical axe violations on the current page (WCAG 2.2 A/AA plus best practices). */
export const collectBlockingViolations = async (page: Page, label: string) => {
  const results = await new AxeBuilder({ page })
    .withTags([
      "wcag2a",
      "wcag2aa",
      "wcag21a",
      "wcag21aa",
      "wcag22aa",
      "best-practice",
    ])
    .analyze();

  return results.violations
    .filter((violation) => violation.impact && BLOCKING.has(violation.impact))
    .map(
      (violation) =>
        `[${label}] ${violation.impact}: ${violation.id} (${violation.help})\n${violation.nodes
          .slice(0, 4)
          .map(
            (node) =>
              `    ${node.target.join(" ")}  ${node.html.slice(0, 160)}
      ${(node.any[0]?.message ?? "").slice(0, 200)}`,
          )
          .join("\n")}`,
    );
};

/** Fails on any serious or critical violation; the message lists the rule, the impact and the nodes. */
export const expectNoBlockingViolations = async (page: Page, label: string) => {
  expect(
    await collectBlockingViolations(page, label),
    `axe on ${label}`,
  ).toEqual([]);
};
