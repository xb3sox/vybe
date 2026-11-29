import { getLocale } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { getUi } from "~/modules/common/components/ui.server";
import { EarningsView } from "~/modules/host/earnings/earnings-view";
import { getEarnings } from "~/modules/host/lib/server";

export const generateMetadata = getMetadata({
  title: "host:earnings.title",
  description: "host:earnings.description",
});

export default async function HostEarningsPage() {
  const locale = await getLocale();
  const [earnings, ui] = await Promise.all([getEarnings(), getUi(locale)]);

  return <EarningsView earnings={earnings} locale={locale} ui={ui} />;
}
