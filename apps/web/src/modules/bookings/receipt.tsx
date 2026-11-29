import { formatDateTime, formatMoney } from "@workspace/i18n";
import { cn } from "@workspace/ui";

import { getTranslation } from "~/lib/i18n";

import type { TripData } from "./lib/server";

const METHODS = ["mada", "card", "applepay", "stcpay", "simulated"] as const;
type Method = (typeof METHODS)[number];
const isMethod = (value: string | null): value is Method =>
  !!value && (METHODS as readonly string[]).includes(value);

const Row = ({
  label,
  value,
  strong,
  muted,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  strong?: boolean;
  muted?: boolean;
}) => (
  <div
    className={cn(
      "flex items-baseline justify-between gap-4",
      strong && "text-foreground font-semibold",
      muted && "text-muted-foreground type-small",
    )}
  >
    <dt>{label}</dt>
    <dd className="type-numeric text-end">{value}</dd>
  </div>
);

/** Receipt: subtotal, fee, VAT (included), total, method, references, ledger history. */
export const Receipt = async ({
  trip,
  locale,
}: {
  trip: TripData;
  locale: string;
}) => {
  const { t } = await getTranslation({ ns: "bookings", locale });
  const { receipt, booking } = trip;
  const money = (halalas: number) =>
    formatMoney(halalas, { locale, currency: receipt.currency });
  const method = isMethod(receipt.method) ? receipt.method : "unknown";

  return (
    <section
      aria-labelledby="receipt-heading"
      className="bg-card flex flex-col gap-5 rounded-xl border p-5 md:p-6"
    >
      <h2 id="receipt-heading" className="type-h3 text-foreground">
        {t("receipt.title")}
      </h2>

      <dl className="type-body text-foreground flex flex-col gap-3">
        <Row
          label={t("receipt.line", {
            price: money(receipt.unitPriceHalalas),
            count: receipt.guests,
          })}
          value={money(receipt.subtotalHalalas)}
        />
        <Row
          label={t("receipt.serviceFee")}
          value={money(receipt.serviceFeeHalalas)}
        />
        <div className="border-t" />
        <Row
          strong
          label={t("receipt.total")}
          value={money(receipt.totalHalalas)}
        />
        <Row muted label={t("receipt.vat")} value={money(receipt.vatHalalas)} />
      </dl>

      <dl className="type-small text-muted-foreground flex flex-col gap-2 border-t pt-4">
        <Row
          label={t("receipt.paidWith")}
          value={t(`receipt.method.${method}`)}
        />
        <Row
          label={t("receipt.reference")}
          value={<span dir="ltr">{receipt.reference}</span>}
        />
        {receipt.providerRef && (
          <Row
            label={t("receipt.providerRef")}
            value={
              <span dir="ltr" className="break-all">
                {receipt.providerRef}
              </span>
            }
          />
        )}
      </dl>

      {receipt.movements.length > 0 && (
        <div className="flex flex-col gap-3 border-t pt-4">
          <h3 className="type-title text-foreground">{t("receipt.history")}</h3>
          <ul className="type-small flex flex-col gap-2">
            {receipt.movements.map((movement, index) => (
              <li
                key={`${movement.type}-${index}`}
                className="flex items-baseline justify-between gap-4"
              >
                <span className="text-muted-foreground">
                  {movement.type === "REFUND"
                    ? t("receipt.refund")
                    : t("receipt.charge")}
                  {" · "}
                  {formatDateTime(movement.createdAt, {
                    locale,
                    timeZone: booking.timezone,
                  })}
                </span>
                <span
                  className={cn(
                    "type-numeric",
                    movement.type === "REFUND"
                      ? "text-success"
                      : "text-foreground",
                  )}
                >
                  {movement.type === "REFUND" ? "−" : ""}
                  {money(movement.amountHalalas)}
                </span>
              </li>
            ))}
          </ul>
          <dl>
            <Row
              strong
              label={t("receipt.netPaid")}
              value={money(receipt.netPaidHalalas)}
            />
          </dl>
        </div>
      )}
    </section>
  );
};
