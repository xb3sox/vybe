import { appConfig } from "~/config/app";

import { absoluteUrl, getAlternates, localePath } from "./links";

import type { Metadata } from "next";

const OG_LOCALE: Record<string, string> = { ar: "ar_SA", en: "en_US" };

const DEFAULT_IMAGE = {
  url: absoluteUrl("/opengraph-image.png"),
  width: 1200,
  height: 630,
  alt: appConfig.name,
};

interface PageMetadataInput {
  readonly locale: string;
  /** Path without the language prefix (`/experiences/slug`). */
  readonly path: string;
  readonly title: string;
  readonly description: string;
  /** Absolute image URL; defaults to the brand card. */
  readonly image?: string;
  /** Keep filtered or paged views out of the index (they stay crawlable). */
  readonly noindex?: boolean;
}

/** Title, description, canonical, hreflang (ar / en / x-default), OG and Twitter. */
export const getPageMetadata = ({
  locale,
  path,
  title,
  description,
  image,
  noindex,
}: PageMetadataInput): Metadata => {
  const images = image ? [{ url: image, alt: title }] : [DEFAULT_IMAGE];
  const url = absoluteUrl(localePath(locale, path));

  return {
    title,
    description,
    alternates: getAlternates(locale, path),
    openGraph: {
      title,
      description,
      url,
      siteName: appConfig.name,
      type: "website",
      locale: OG_LOCALE[locale],
      alternateLocale: Object.entries(OG_LOCALE)
        .filter(([key]) => key !== locale)
        .map(([, value]) => value),
      images,
    },
    twitter: { card: "summary_large_image", title, description, images },
    ...(noindex && { robots: { index: false, follow: true } }),
  };
};

/** Clamps a meta description at a word boundary. */
export const toDescription = (text: string, max = 155) => {
  const clean = text.replaceAll(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;

  const cut = clean.slice(0, max - 1);

  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 30)).trimEnd()}…`;
};

/** Structured data. `<` is escaped so listing text can never close the tag. */
export const JsonLd = ({ data }: { readonly data: object }) => (
  <script
    type="application/ld+json"
    // eslint-disable-next-line react/no-danger -- JSON-LD has to be raw text; `<` is escaped above.
    dangerouslySetInnerHTML={{
      __html: JSON.stringify(data).replaceAll("<", String.raw`\u003c`),
    }}
  />
);
