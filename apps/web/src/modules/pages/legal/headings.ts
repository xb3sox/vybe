import { Children, isValidElement } from "react";

/** Anchor id of a heading: its own words, so links stay readable in both languages. */
export const toAnchor = (text: string) =>
  text
    .trim()
    .replaceAll(/[^\p{L}\p{N}\s-]/gu, "")
    .replaceAll(/\s+/g, "-");

/** The `##` headings of a Markdown document, in order, for the table of contents. */
export const getHeadings = (markdown: string) =>
  [...markdown.matchAll(/^##\s+(.+)$/gm)].map((match) => {
    const text = (match[1] ?? "").trim();

    return { id: toAnchor(text), text };
  });

/** Plain text of whatever MDX put inside a heading. */
export const getNodeText = (node: React.ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (isValidElement<{ children?: React.ReactNode }>(node)) {
    return getNodeText(node.props.children);
  }

  return Children.toArray(node).map(getNodeText).join("");
};
