import { requireSession } from "~/lib/auth/guards";
import { getLocale } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import {
  CheckoutUnavailable,
  CheckoutView,
} from "~/modules/bookings/checkout/checkout-view";
import { getCheckoutQuote } from "~/modules/bookings/lib/server";
import { PageContainer } from "~/modules/common/components/headings";
import { getUi } from "~/modules/common/components/ui.server";

export const generateMetadata = getMetadata({
  title: "bookings:checkout.title",
  description: "bookings:checkout.description",
});

const first = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

/** `/checkout?slot=<slotId>&guests=<n>` — the quote is always computed by the API. */
export default async function CheckoutPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [searchParams, locale, { user }] = await Promise.all([
    props.searchParams,
    getLocale(),
    requireSession(),
  ]);
  const slot = first(searchParams.slot) ?? "";
  const guests = Number.parseInt(first(searchParams.guests) ?? "1", 10);

  const [data, ui] = await Promise.all([
    slot && Number.isInteger(guests) && guests > 0
      ? getCheckoutQuote(slot, guests)
      : Promise.resolve(null),
    getUi(locale),
  ]);

  return (
    <PageContainer>
      {data ? (
        <CheckoutView
          data={data}
          locale={locale}
          ui={ui}
          isVerified={user.emailVerified}
        />
      ) : (
        <CheckoutUnavailable locale={locale} />
      )}
    </PageContainer>
  );
}
