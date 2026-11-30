import { Geist_Mono, IBM_Plex_Sans_Arabic, Readex_Pro } from "next/font/google";

import { isLocaleSupported, LocaleDirection } from "@workspace/i18n";
import { cn, ThemeFont, THEME_RADIUS_VALUES } from "@workspace/ui";

import { appConfig } from "~/config/app";

/*
 * Vybe type (direction A "Majlis"), see DESIGN.md:
 * - Readex Pro: headings and the wordmark. One variable family drawn for Arabic and Latin together.
 * - IBM Plex Sans Arabic: body and UI text. It carries its own Latin (IBM Plex Sans), so both
 *   scripts share one voice.
 *
 * `subsets` only picks what is PRELOADED: every subset stays in the CSS and loads when text
 * needs it. Preloads are per layout, not per locale, so only the Arabic faces are preloaded:
 * Arabic is the default locale and Arabic text reflows when it swaps in late (layout shift),
 * while the Latin fallback is metric-matched (measured shift 0.0005 at most). Preloading all 8 files starved the
 * CSS and the hero photo on slow networks (docs/quality/perf-a11y-report.md).
 */
const heading = Readex_Pro({
  subsets: ["arabic"],
  display: "swap",
  variable: "--font-display",
});

const body = IBM_Plex_Sans_Arabic({
  subsets: ["arabic"],
  display: "swap",
  variable: "--font-body",
  weight: ["400", "500", "600"],
});

const mono = Geist_Mono({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-mono",
  weight: ["400", "500"],
  preload: false,
});

interface BaseLayoutProps {
  readonly locale: string;
  readonly nonce?: string;
  readonly children: React.ReactNode;
}

export const BaseLayout = ({ children, locale, nonce }: BaseLayoutProps) => {
  return (
    <html
      lang={locale}
      dir={isLocaleSupported(locale) ? LocaleDirection[locale] : "ltr"}
      className={cn(heading.variable, body.variable, mono.variable)}
      data-scroll-behavior="smooth"
      data-theme={appConfig.theme.color}
      suppressHydrationWarning
    >
      <body
        suppressHydrationWarning
        className="bg-background text-foreground flex min-h-screen flex-col font-sans antialiased"
      >
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var c=JSON.parse(localStorage.getItem("theme-config")).state.config;var d=document.documentElement;if(c.color)d.dataset.theme=c.color;var r=${JSON.stringify(THEME_RADIUS_VALUES)}[c.radius];if(r)d.style.setProperty("--radius",r);if(c.font&&c.font!=="${ThemeFont.SANS}")d.style.setProperty("--font-sans","var(--font-"+c.font+")")}catch(e){}})()`,
          }}
        />
        {children}
      </body>
    </html>
  );
};
