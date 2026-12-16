import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import localFont from "next/font/local";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider } from "next-themes";

// [Round-8] The CSP strategy (src/proxy.ts) stamps a PER-REQUEST nonce on
// every rendered <script>. Static prerendering bakes HTML at build time where
// no request (and therefore no nonce) exists — the docs are explicit that
// nonce-based CSP requires dynamic rendering. Verified in the isolated
// production build: `/` was prerendered static (○), which would ship
// nonce-less HTML under a nonce-enforcing CSP and kill hydration on the
// published deployment. Forcing dynamic rendering makes production behave
// exactly like the dev server we browser-verified (fresh nonce per request,
// zero CSP violations). The app is a client-side SPA over per-request APIs,
// so nothing depended on static optimization.
export const dynamic = "force-dynamic";

// [Round-7a availability hotfix] The brand fonts are self-hosted variable files
// instead of next/font/google, which fetches from fonts.gstatic.com at BUILD
// time. A sandbox restart once wiped the Turbopack font cache and its cold-boot
// refetch failed -> cached broken import map -> every route 500ing (preview AND
// the published domain down). Local files remove the external build-time
// dependency entirely; identical CSS variables keep the design system intact.
// Files are the latin-subset variable woff2 (covers U+0000-00FF incl. Latin-1
// accents), downloaded verbatim from the Google Fonts v22/v20 releases.
//
// Display face: Bricolage Grotesque (SIL OFL 1.1, licence in
// src/fonts/BricolageGrotesque-OFL.txt), the Fontsource latin wght+opsz
// variable file. Headings and prices only; Inter stays the body/UI face.
// The CSS variable keeps its historical name (--font-space-grotesk) because
// globals.css maps it to --font-display; renaming it would touch every reader.
const display = localFont({
  src: "../fonts/BricolageGrotesque-Variable.woff2",
  variable: "--font-space-grotesk",
  weight: "200 800",
  display: "swap",
});

const body = localFont({
  src: "../fonts/Inter-Variable.woff2",
  variable: "--font-inter",
  weight: "100 900",
  display: "swap",
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
const siteOrigin = new URL(SITE_URL);

// [A3-SEO] one-time loud warning (never a throw): a production deploy without
// NEXT_PUBLIC_SITE_URL still boots, but canonical/OG/sitemap URLs fall back to
// localhost and must be fixed via env on the platform.
if (process.env.NODE_ENV === "production" && !process.env.NEXT_PUBLIC_SITE_URL) {
  console.warn(
    "[metadata] NEXT_PUBLIC_SITE_URL is not set in production: canonical, OpenGraph, twitter and JSON-LD URLs fall back to http://localhost:3000. Set NEXT_PUBLIC_SITE_URL to the deployed origin."
  );
}

export const metadata: Metadata = {
  metadataBase: siteOrigin,
  title: { default: "VYBE: Never bored again", template: "%s | VYBE" },
  description:
    "Discover unforgettable experiences, meet people who get you, and make every city feel like home. Book, connect, and earn on VYBE.",
  keywords: [
    "VYBE",
    "experiences",
    "activities",
    "marketplace",
    "things to do",
    "meet people",
    "host",
  ],
  authors: [{ name: "VYBE" }],
  // [A3-SEO] the SPA root is the only server-rendered document; everything
  // else is a hash route handled client-side, so canonical is always "/"
  alternates: { canonical: "/" },
  icons: {
    icon: "/favicon.svg",
    apple: "/icon-512.png",
  },
  manifest: "/manifest.webmanifest",
  openGraph: {
    title: "VYBE: Never bored again",
    description:
      "Discover unforgettable experiences, meet people who get you, and make every city feel like home.",
    // derived from metadataBase so a production origin change propagates
    url: new URL("/", siteOrigin),
    siteName: "VYBE",
    type: "website",
    images: ["/og.jpg"],
  },
  twitter: {
    card: "summary_large_image",
    title: "VYBE: Never bored again",
    description:
      "Discover unforgettable experiences, meet people who get you, and make every city feel like home.",
    images: ["/og.jpg"],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf6f0" },
    { media: "(prefers-color-scheme: dark)", color: "#131009" },
  ],
  width: "device-width",
  initialScale: 1,
}

// [A3-SEO] Organization + WebSite structured data. The CSP (src/proxy.ts)
// requires a nonce on EVERY inline script: the edge gate mirrors the nonce
// into the request headers ("x-nonce"), which is readable server-side here.
// Rendering it without a nonce would ship a script the browser refuses to
// parse, so the block is only rendered when the nonce is present.
function organizationJsonLd(): string {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        name: "VYBE",
        url: siteOrigin.toString(),
        logo: new URL("/og.jpg", siteOrigin).toString(),
      },
      {
        "@type": "WebSite",
        name: "VYBE",
        url: siteOrigin.toString(),
      },
    ],
  });
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <body
        className={`${display.variable} ${body.variable} font-sans antialiased bg-background text-foreground`}
      >
        {nonce ? (
          // suppressHydrationWarning: the nonce is per-request, so a cached RSC
          // payload can hydrate against HTML carrying a fresh nonce. The DOM
          // attribute is what CSP reads at parse time; the prop diff is inert.
          <script
            type="application/ld+json"
            nonce={nonce}
            suppressHydrationWarning
            dangerouslySetInnerHTML={{ __html: organizationJsonLd() }}
          />
        ) : null}
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} nonce={nonce}>
          {/* skip link rendered inside VybeApp (client) so it can manage focus */}
          {children}
          {/* Task 3-b: all Toaster config lives in ui/sonner.tsx (bottom-right,
              safe-area aware, token-styled) — keep this mount bare. */}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
