import {
  Geist_Mono,
  Geist,
  IBM_Plex_Sans_Arabic,
  Source_Serif_4,
} from "next/font/google";

import { isLocaleSupported, LocaleDirection } from "@workspace/i18n";
import { cn, ThemeFont, THEME_RADIUS_VALUES } from "@workspace/ui";

import { appConfig } from "~/config/app";

/* Latin UI face. The Arabic face is listed first in `--font-sans` (see globals.css). */
const latin = Geist({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-latin",
});

const arabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic"],
  display: "swap",
  variable: "--font-arabic",
  weight: ["400", "500", "600", "700"],
});

const serif = Source_Serif_4({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-serif",
  weight: ["400", "500", "600", "700"],
});

const mono = Geist_Mono({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-mono",
  weight: ["300", "400", "500"],
});

interface BaseLayoutProps {
  readonly locale: string;
  readonly children: React.ReactNode;
}

export const BaseLayout = ({ children, locale }: BaseLayoutProps) => {
  return (
    <html
      lang={locale}
      dir={isLocaleSupported(locale) ? LocaleDirection[locale] : "ltr"}
      className={cn(
        latin.variable,
        arabic.variable,
        serif.variable,
        mono.variable,
      )}
      data-scroll-behavior="smooth"
      data-theme={appConfig.theme.color}
      suppressHydrationWarning
    >
      <body
        suppressHydrationWarning
        className="bg-background text-foreground flex min-h-screen flex-col font-sans antialiased"
      >
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var c=JSON.parse(localStorage.getItem("theme-config")).state.config;var d=document.documentElement;if(c.color)d.dataset.theme=c.color;var r=${JSON.stringify(THEME_RADIUS_VALUES)}[c.radius];if(r)d.style.setProperty("--radius",r);if(c.font&&c.font!=="${ThemeFont.SANS}")d.style.setProperty("--font-sans","var(--font-"+c.font+")")}catch(e){}})()`,
          }}
        />
        {children}
      </body>
    </html>
  );
};
