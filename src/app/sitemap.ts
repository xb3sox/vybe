import type { MetadataRoute } from "next";
import { db } from "@/lib/db";

// [A3-SEO] sitemap for the single-page app. The UI is one document at "/" that
// switches views via location.hash (src/lib/store.ts encodeView), so the only
// crawlable deep links are hash fragments. The experience cap (500) keeps the
// payload bounded and the query cheap.
//
// Hash routes that decode to a real view (verified against decodeHash in
// src/lib/store.ts): "#/experience/{id}", "#/discover", "#/communities".
// Per-community detail hashes are intentionally NOT emitted: decodeHash has no
// "communities/{id}" case (any second segment falls through to "#/discover"),
// so they would be 200 duplicate soft URLs of the discover page. City/category
// anchors are skipped for the same reason: discover filters live in client
// state, not in the hash. "#/communities" and "#/discover" are emitted once.
//
// The sitemap must never 500: any database failure degrades to the root entry
// set. Dynamic rendering keeps it fresh (no build-time DB dependency).

const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(
  /\/+$/,
  ""
);

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Experience rows carry createdAt only (no updatedAt column), so lastmod
  // uses createdAt — the only timestamp these rows have.
  const base: MetadataRoute.Sitemap = [
    { url: `${SITE}/`, changeFrequency: "daily", priority: 1 },
    { url: `${SITE}/#/discover`, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE}/#/communities`, changeFrequency: "weekly", priority: 0.6 },
  ];
  try {
    const experiences = await db.experience.findMany({
      where: { status: "APPROVED" },
      select: { id: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    return [
      ...base,
      ...experiences.map((e) => ({
        url: `${SITE}/#/experience/${e.id}`,
        lastModified: e.createdAt,
        changeFrequency: "weekly" as const,
        priority: 0.8,
      })),
    ];
  } catch (e) {
    console.error("[sitemap] database unavailable; serving root-only sitemap:", e);
    return base;
  }
}
