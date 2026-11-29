import { Heading, Link, Text } from "react-email";

import { colors } from "./layout";

import type { PropsWithChildren } from "react";

export const Title = ({ children }: PropsWithChildren) => (
  <Heading
    as="h1"
    className="vb-text"
    style={{
      color: colors.text,
      fontSize: 24,
      lineHeight: "32px",
      fontWeight: 700,
      margin: "0 0 12px",
    }}
  >
    {children}
  </Heading>
);

export const Paragraph = ({
  children,
  muted,
}: PropsWithChildren<{ muted?: boolean }>) => (
  <Text
    className={muted ? "vb-muted" : "vb-text"}
    style={{
      color: muted ? colors.muted : colors.text,
      fontSize: muted ? 13 : 16,
      lineHeight: muted ? "20px" : "26px",
      margin: "0 0 14px",
    }}
  >
    {children}
  </Text>
);

/** Bulletproof button: a plain styled link that survives Outlook and dark mode. */
export const Cta = ({
  href,
  children,
}: PropsWithChildren<{ href: string }>) => (
  <Text style={{ margin: "20px 0" }}>
    <Link
      className="vb-btn"
      href={href}
      style={{
        display: "inline-block",
        backgroundColor: colors.primary,
        color: colors.primaryText,
        fontSize: 16,
        fontWeight: 600,
        lineHeight: "24px",
        padding: "12px 24px",
        borderRadius: 8,
        textDecoration: "none",
      }}
    >
      {children}
    </Link>
  </Text>
);

export interface Row {
  label: string;
  value: string;
  strong?: boolean;
}

/** Label / value list. Stacks on phones, two columns elsewhere. */
export const Rows = ({ rows }: { rows: readonly Row[] }) => (
  <table
    role="presentation"
    width="100%"
    cellPadding={0}
    cellSpacing={0}
    className="vb-tint"
    style={{
      backgroundColor: colors.tint,
      borderRadius: 8,
      margin: "8px 0 16px",
      padding: "6px 16px",
      width: "100%",
    }}
  >
    <tbody>
      {rows.map((row) => (
        <tr key={row.label}>
          <td
            className="vb-row-label vb-muted"
            style={{
              color: colors.muted,
              fontSize: 14,
              lineHeight: "20px",
              padding: "8px 12px",
              verticalAlign: "top",
            }}
          >
            {row.label}
          </td>
          <td
            className="vb-row-value vb-text"
            style={{
              color: colors.text,
              fontSize: 15,
              lineHeight: "22px",
              fontWeight: row.strong ? 700 : 400,
              padding: "8px 12px",
              verticalAlign: "top",
            }}
          >
            {row.value}
          </td>
        </tr>
      ))}
    </tbody>
  </table>
);

export const TextLink = ({
  href,
  children,
}: PropsWithChildren<{ href: string }>) => (
  <Link
    className="vb-link"
    href={href}
    style={{ color: colors.primary, textDecoration: "underline" }}
  >
    {children}
  </Link>
);
