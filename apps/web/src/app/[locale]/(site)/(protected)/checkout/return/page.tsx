import { notFound } from "next/navigation";

import { getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { ReturnStatus } from "~/modules/bookings/checkout/return-status";
import { PageContainer } from "~/modules/common/components/headings";

export const generateMetadata = getMetadata({
  title: "bookings:return.title",
  description: "bookings:checkout.description",
});

/** Provider redirect target. The status shown comes from a server-side provider fetch. */
export default async function CheckoutReturnPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { booking, kind } = await props.searchParams;
  if (typeof booking !== "string" || !booking) notFound();
  const { t } = await getTranslation({ ns: "bookings" });

  return (
    <PageContainer className="max-w-2xl">
      <h1 className="sr-only">{t("return.title")}</h1>
      <ReturnStatus bookingId={booking} isAmend={kind === "amend"} />
    </PageContainer>
  );
}
