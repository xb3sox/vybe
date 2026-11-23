import type { MetadataRoute } from "next";

// [A3-SEO][F12] robots served by the app-router metadata route so the Sitemap
// line is origin-correct (NEXT_PUBLIC_SITE_URL, same derivation as sitemap.ts).
// Replaces the deleted static public/robots.txt, whose Sitemap URL was baked to
// localhost and which shadowed this route anyway.
const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(
  /\/+$/,
  ""
);

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: "/api" }],
    sitemap: `${SITE}/sitemap.xml`,
  };
}
