import { getLocale } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { getOverview } from "~/modules/host/lib/server";
import { OverviewView } from "~/modules/host/overview/overview-view";

export const generateMetadata = getMetadata({
  title: "host:index.title",
  description: "host:index.description",
});

export default async function HostPage() {
  const [overview, locale] = await Promise.all([getOverview(), getLocale()]);

  return <OverviewView overview={overview} locale={locale} />;
}
