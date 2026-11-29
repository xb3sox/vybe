import { notFound } from "next/navigation";

import { formatMoney } from "@workspace/i18n";
import { buttonVariants } from "@workspace/ui-web/button";

import { pathsConfig } from "~/config/paths";
import { getLocale, getTranslation } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { PaySimulator } from "~/modules/bookings/checkout/pay-simulator";
import { getFakePayment } from "~/modules/bookings/lib/server";
import {
  PageContainer,
  PageHeader,
} from "~/modules/common/components/headings";
import { TurboLink } from "~/modules/common/turbo-link";

export const generateMetadata = getMetadata({
  title: "bookings:pay.title",
  description: "bookings:pay.description",
});

/** Fake hosted payment page. 404 whenever a real provider is configured. */
export default async function PaySimulatorPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ ref }, locale] = await Promise.all([
    props.searchParams,
    getLocale(),
  ]);
  const providerRef = typeof ref === "string" ? ref : "";
  const [payment, { t }] = await Promise.all([
    providerRef ? getFakePayment(providerRef) : Promise.resolve(null),
    getTranslation({ ns: "bookings", locale }),
  ]);
  if (!payment) notFound();

  const title = locale === "ar" ? payment.titleAr : payment.titleEn;

  return (
    <PageContainer className="max-w-xl">
      <PageHeader title={t("pay.title")} description={t("pay.description")} />
      <section className="bg-card flex flex-col gap-5 rounded-xl border p-5 md:p-6">
        <div className="flex flex-col gap-1">
          <p className="type-title text-foreground">{title}</p>
          <p className="type-small text-muted-foreground" dir="ltr">
            {payment.code}
          </p>
        </div>
        <p className="flex items-baseline justify-between gap-4 border-t pt-4">
          <span className="type-body text-muted-foreground">
            {t("pay.amount")}
          </span>
          <span className="type-h3 type-numeric text-foreground">
            {formatMoney(payment.amountHalalas, {
              locale,
              currency: payment.currency,
            })}
          </span>
        </p>
        {payment.status === "PENDING" ? (
          <PaySimulator
            providerRef={providerRef}
            bookingId={payment.bookingId}
            isAmend={payment.isAmend}
            amountHalalas={payment.amountHalalas}
            currency={payment.currency}
            locale={locale}
          />
        ) : (
          <div className="flex flex-col gap-3">
            <p className="type-body text-foreground">{t("pay.done")}</p>
            <TurboLink
              href={pathsConfig.trip(payment.bookingId)}
              className={buttonVariants()}
            >
              {t("pay.back")}
            </TurboLink>
          </div>
        )}
      </section>
    </PageContainer>
  );
}
