import { notFound } from "next/navigation";

import {
  CollectionType,
  getContentItemBySlug,
  getContentItems,
} from "@workspace/cms";

import { pathsConfig } from "~/config/paths";
import { getPageMetadata } from "~/modules/experiences/lib/seo";
import { LegalView } from "~/modules/pages/legal/legal-view";

import type { Metadata } from "next";

interface PageParams {
  params: Promise<{ slug: string; locale: string }>;
}

const getItem = async ({ params }: PageParams) => {
  const { slug, locale } = await params;
  const item = getContentItemBySlug({
    collection: CollectionType.LEGAL,
    slug,
    locale,
  });

  return { item, locale };
};

export default async function LegalPage(props: PageParams) {
  const { item, locale } = await getItem(props);
  if (!item) return notFound();

  return <LegalView item={item} locale={locale} />;
}

export function generateStaticParams() {
  return getContentItems({ collection: CollectionType.LEGAL }).items.map(
    ({ slug }) => ({ slug }),
  );
}

export async function generateMetadata(props: PageParams): Promise<Metadata> {
  const { item, locale } = await getItem(props);
  if (!item) return notFound();

  return getPageMetadata({
    locale,
    path: pathsConfig.marketing.legal(item.slug),
    title: item.title,
    description: item.description,
  });
}
