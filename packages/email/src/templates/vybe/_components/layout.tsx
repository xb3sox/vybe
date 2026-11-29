import {
  Body,
  Container,
  Head,
  Html,
  Img,
  Link,
  Preview,
  Section,
  Text,
} from "react-email";

import { LocaleDirection } from "@workspace/i18n";

import type { PropsWithChildren } from "react";

/**
 * Vybe email shell. Colours are the DESIGN.md tokens, written as inline light styles
 * with `vb-*` classes the `<style>` block flips for clients that honour
 * `prefers-color-scheme: dark` (Apple Mail, iOS, Outlook.com, Gmail app on iOS).
 * Mobile: one fluid 600px column, 16px gutters, nothing wider than 360px needs.
 */
export const colors = {
  page: "#FAF6EF",
  card: "#FFFFFF",
  text: "#1F1A17",
  muted: "#675B51",
  border: "#E2D8C8",
  primary: "#A8401F",
  primaryText: "#FFFFFF",
  tint: "#F0E9DD",
} as const;

const darkCss = `
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  @media (prefers-color-scheme: dark) {
    .vb-page { background-color: #171310 !important; }
    .vb-card { background-color: #211B17 !important; }
    .vb-text { color: #F4EDE2 !important; }
    .vb-muted { color: #B8AB9C !important; }
    .vb-border { border-color: #3A322C !important; }
    .vb-tint { background-color: #2A2420 !important; }
    .vb-btn { background-color: #EE9670 !important; color: #2A1208 !important; }
    .vb-link { color: #EE9670 !important; }
  }
  @media only screen and (max-width: 480px) {
    .vb-card { padding: 20px 16px !important; }
    .vb-row-label, .vb-row-value { display: block !important; width: 100% !important; text-align: start !important; }
  }
`;

const fontStack =
  "'IBM Plex Sans Arabic','Segoe UI',Tahoma,Arial,Helvetica,sans-serif";

export const VybeLayout = ({
  children,
  locale,
  origin,
  preview,
  footer,
  help,
}: PropsWithChildren<{
  locale: "ar" | "en";
  origin: string;
  preview: string;
  footer: string;
  help: string;
}>) => {
  const dir = LocaleDirection[locale];
  const localePrefix = locale === "en" ? "/en" : "";

  return (
    <Html lang={locale} dir={dir}>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <meta name="supported-color-schemes" content="light dark" />
        <style>{darkCss}</style>
      </Head>
      <Preview>{preview}</Preview>
      <Body
        className="vb-page"
        style={{
          margin: 0,
          padding: "16px 0",
          backgroundColor: colors.page,
          fontFamily: fontStack,
          direction: dir,
        }}
      >
        <Container
          className="vb-card vb-border"
          style={{
            maxWidth: 600,
            width: "100%",
            backgroundColor: colors.card,
            border: `1px solid ${colors.border}`,
            borderRadius: 12,
            padding: "28px 24px",
            direction: dir,
            textAlign: dir === "rtl" ? "right" : "left",
          }}
        >
          <Section>
            <Img
              src={`${origin}/images/email-header.png`}
              alt="Vybe | فايب"
              width={552}
              height={129}
              style={{
                width: "100%",
                maxWidth: 552,
                height: "auto",
                borderRadius: 8,
                marginBottom: 24,
              }}
            />
          </Section>
          {children}
          <Section
            className="vb-border"
            style={{
              borderTop: `1px solid ${colors.border}`,
              marginTop: 28,
              paddingTop: 16,
            }}
          >
            <Text
              className="vb-muted"
              style={{
                color: colors.muted,
                fontSize: 13,
                lineHeight: "20px",
                margin: "0 0 6px",
              }}
            >
              <Link
                className="vb-link"
                href={`${origin}${localePrefix}/help`}
                style={{ color: colors.primary }}
              >
                {help}
              </Link>
            </Text>
            <Text
              className="vb-muted"
              style={{
                color: colors.muted,
                fontSize: 12,
                lineHeight: "18px",
                margin: 0,
              }}
            >
              {footer}
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
};
