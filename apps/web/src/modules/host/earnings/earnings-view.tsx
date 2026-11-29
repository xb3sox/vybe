import { formatDate, formatMoney, formatNumber } from "@workspace/i18n";
import { BPS_DENOMINATOR, HOST_SHARE_BPS } from "@workspace/shared/constants";
import { Icons } from "@workspace/ui-web/icons";

import { getTranslation } from "~/lib/i18n";
import {
  PageContainer,
  PageHeader,
  SectionHeading,
} from "~/modules/common/components/headings";
import { StatCard } from "~/modules/common/components/stat-card";
import { StatusBadge } from "~/modules/common/components/status-badge";

import { Panel } from "../lib/fields";
import { formatDay, titleOf } from "../lib/format";
import { DestinationForm, PayoutForm } from "./payout-forms";

import type { EarningsData } from "../lib/server";
import type { UiLabels } from "~/modules/common/components/ui-labels";

/** `payout.note` of a request the system released after a late refund. */
const PAYOUT_HELD_FOR_REFUND = "REFUND_ADJUSTMENT";

export const EarningsView = async ({
  earnings,
  locale,
  ui,
}: {
  earnings: EarningsData;
  locale: string;
  ui: UiLabels;
}) => {
  const { t } = await getTranslation({ ns: "host", locale });
  const money = (halalas: number) =>
    formatMoney(halalas, { locale, currency: earnings.currency });
  const feePercent = formatNumber(
    (BPS_DENOMINATOR - HOST_SHARE_BPS) / BPS_DENOMINATOR,
    { locale, style: "percent" },
  );
  const canRequest =
    !earnings.hasOpenPayout &&
    !!earnings.destination &&
    earnings.availableHalalas >= earnings.minPayoutHalalas;
  const blocker = earnings.hasOpenPayout
    ? t("earnings.request.open")
    : !earnings.destination
      ? t("earnings.request.needIban")
      : t("earnings.request.belowMinimum", {
          min: money(earnings.minPayoutHalalas),
        });

  return (
    <PageContainer>
      <PageHeader
        title={t("earnings.title")}
        description={t("earnings.description")}
      />

      <section aria-label={t("earnings.balance")}>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <li>
            <StatCard
              label={t("earnings.available")}
              value={money(earnings.availableHalalas)}
              hint={t("earnings.availableHint")}
              icon={<Icons.Wallet />}
            />
          </li>
          <li>
            <StatCard
              label={t("earnings.reserved")}
              value={money(earnings.reservedHalalas)}
              hint={t("earnings.reservedHint")}
              icon={<Icons.ClockFading />}
            />
          </li>
          <li>
            <StatCard
              label={t("earnings.upcoming")}
              value={money(earnings.upcomingHalalas)}
              hint={t("earnings.upcomingHint")}
              icon={<Icons.CalendarDays />}
            />
          </li>
          <li>
            <StatCard
              label={t("earnings.paidOut")}
              value={money(earnings.paidOutHalalas)}
              hint={t("earnings.paidOutHint")}
              icon={<Icons.HandCoins />}
            />
          </li>
        </ul>
        <p className="type-caption text-muted-foreground mt-3">
          {t("earnings.feeNote", { percent: feePercent })}
        </p>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section
          className="flex flex-col gap-4"
          aria-labelledby="payout-request"
        >
          <SectionHeading
            as="h2"
            headingId="payout-request"
            title={t("earnings.request.title")}
          />
          <Panel>
            {canRequest ? (
              <PayoutForm
                availableHalalas={earnings.availableHalalas}
                minPayoutHalalas={earnings.minPayoutHalalas}
                currency={earnings.currency}
                locale={locale}
              />
            ) : (
              <p className="type-body text-muted-foreground text-pretty">
                {blocker}
              </p>
            )}
            <p className="type-caption text-muted-foreground">
              {t("earnings.request.note")}
            </p>
          </Panel>
        </section>

        <section className="flex flex-col gap-4" aria-labelledby="payout-iban">
          <SectionHeading
            as="h2"
            headingId="payout-iban"
            title={t("earnings.destination.title")}
          />
          <Panel>
            <DestinationForm current={earnings.destination} />
            <p className="type-caption text-muted-foreground">
              {t("earnings.destination.privacy")}
            </p>
          </Panel>
        </section>
      </div>

      <section className="flex flex-col gap-4" aria-labelledby="payout-history">
        <SectionHeading
          as="h2"
          headingId="payout-history"
          title={t("earnings.history.title")}
        />
        {earnings.payouts.length === 0 ? (
          <p className="type-body text-muted-foreground">
            {t("earnings.history.empty")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {earnings.payouts.map((payout) => (
              <li
                key={payout.id}
                className="bg-card flex items-center justify-between gap-3 rounded-xl border p-4"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="font-heading type-numeric text-foreground text-lg font-semibold">
                    {money(payout.amountHalalas)}
                  </p>
                  <p className="type-caption text-muted-foreground">
                    {formatDate(payout.createdAt, { locale })}
                    {payout.destinationLabel && (
                      <>
                        {" · "}
                        <bdi dir="ltr">
                          •••• {payout.destinationLabel.slice(-4)}
                        </bdi>
                      </>
                    )}
                  </p>
                  {payout.note && (
                    <p className="type-small text-foreground">
                      {payout.note === PAYOUT_HELD_FOR_REFUND
                        ? t("earnings.history.heldForRefund")
                        : payout.note}
                    </p>
                  )}
                </div>
                <StatusBadge ui={ui} kind="payout" status={payout.status} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="earning-list">
        <SectionHeading
          as="h2"
          headingId="earning-list"
          title={t("earnings.list.title")}
          description={t("earnings.list.description")}
        />
        {earnings.earnings.length === 0 ? (
          <p className="type-body text-muted-foreground">
            {t("earnings.list.empty")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {earnings.earnings.map((earning) => (
              <li
                key={earning.id}
                className="bg-card flex items-center justify-between gap-3 rounded-xl border p-4"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="type-body text-foreground truncate">
                    {titleOf(earning, locale)}
                  </p>
                  <p className="type-caption text-muted-foreground">
                    {formatDay(earning.startsAt, {
                      locale,
                      timeZone: earning.timezone,
                    })}
                    {" · "}
                    {t("earnings.list.guests", { count: earning.guests })}
                  </p>
                </div>
                <p className="type-numeric text-foreground shrink-0 font-medium">
                  {money(earning.amountHalalas)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </PageContainer>
  );
};
