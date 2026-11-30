import { formatDateTime, formatMoney } from "@workspace/i18n";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";

import { DataTable, Td, Th, Tr } from "../components/data-table";
import { Pill } from "../components/pill";
import { hrefWith } from "../lib/params";
import { OpsReviewActions } from "./ops-actions";
import { OpsPagination, waitingLabel } from "./ops-shared";

import type { OpsChargesPage, OpsRefundsPage } from "../lib/api";

const base = pathsConfig.admin.operations;

/** Booking code + provider reference: ids keep LTR order inside Arabic text. */
const Ref = ({ value }: { readonly value: string | null }) => (
  <bdi dir="ltr" className="type-caption break-all">
    {value ?? "—"}
  </bdi>
);

/** Refund attempts the provider has not confirmed (stuck) or parked in REVIEW. */
export const RefundReviewList = async ({ data }: { data: OpsRefundsPage }) => {
  const { t, i18n } = await getTranslation({ ns: "moderation" });
  const locale = i18n.language;

  if (data.items.length === 0) {
    return (
      <>
        <EmptyState
          title={t("ops.refunds.empty.title")}
          description={t("ops.refunds.empty.description")}
        />
        {/* Past the last page (e.g. its last row was resolved): a way back. */}
        {data.page > 1 && (
          <OpsPagination
            t={t}
            locale={locale}
            data={data}
            hrefFor={(page) => hrefWith(base, { tab: "refunds", page })}
          />
        )}
      </>
    );
  }

  return (
    <>
      <DataTable caption={t("ops.tabs.refunds")}>
        <thead>
          <tr>
            <Th sticky>{t("ops.columns.booking")}</Th>
            <Th>{t("ops.columns.amount")}</Th>
            <Th>{t("ops.columns.providerRef")}</Th>
            <Th>{t("ops.columns.age")}</Th>
            <Th>{t("ops.columns.status")}</Th>
            <Th>{t("common.actions")}</Th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((item) => {
            const money = (halalas: number) =>
              formatMoney(halalas, { locale, currency: item.currency });

            return (
              <Tr key={item.id}>
                <Td sticky>
                  <bdi dir="ltr" className="font-medium whitespace-nowrap">
                    {item.bookingCode}
                  </bdi>
                </Td>
                <Td className="type-numeric whitespace-nowrap">
                  <span className="block font-medium">
                    {money(item.amountHalalas)}
                  </span>
                  {item.refundedHalalas > 0 && (
                    <span className="type-caption text-muted-foreground block">
                      {t("ops.refunds.refunded", {
                        amount: money(item.refundedHalalas),
                      })}
                    </span>
                  )}
                </Td>
                <Td className="max-w-56">
                  <Ref value={item.providerChargeRef} />
                </Td>
                <Td className="type-numeric whitespace-nowrap">
                  <span className="block">
                    {waitingLabel(t, item.waitingMinutes, locale)}
                  </span>
                  <span className="type-caption text-muted-foreground block">
                    {item.postedAt
                      ? t("ops.refunds.sent", {
                          date: formatDateTime(item.postedAt, { locale }),
                        })
                      : t("ops.refunds.notSent")}
                  </span>
                </Td>
                <Td>
                  <Pill tone={item.status === "REVIEW" ? "danger" : "warning"}>
                    {item.status === "REVIEW"
                      ? t("ops.refunds.status.REVIEW")
                      : t("ops.refunds.status.PENDING")}
                  </Pill>
                </Td>
                <Td>
                  <OpsReviewActions kind="refund" id={item.id} />
                </Td>
              </Tr>
            );
          })}
        </tbody>
      </DataTable>
      <OpsPagination
        t={t}
        locale={locale}
        data={data}
        hrefFor={(page) => hrefWith(base, { tab: "refunds", page })}
      />
    </>
  );
};

/** Paid at the provider, but not what the booking asked for: held for a human. */
export const ChargeReviewList = async ({ data }: { data: OpsChargesPage }) => {
  const { t, i18n } = await getTranslation({ ns: "moderation" });
  const locale = i18n.language;

  if (data.items.length === 0) {
    return (
      <>
        <EmptyState
          title={t("ops.charges.empty.title")}
          description={t("ops.charges.empty.description")}
        />
        {/* Past the last page (e.g. its last row was resolved): a way back. */}
        {data.page > 1 && (
          <OpsPagination
            t={t}
            locale={locale}
            data={data}
            hrefFor={(page) => hrefWith(base, { tab: "charges", page })}
          />
        )}
      </>
    );
  }

  return (
    <>
      <DataTable caption={t("ops.tabs.charges")}>
        <thead>
          <tr>
            <Th sticky>{t("ops.columns.booking")}</Th>
            <Th>{t("ops.columns.amount")}</Th>
            <Th>{t("ops.columns.providerRef")}</Th>
            <Th>{t("ops.columns.age")}</Th>
            <Th>{t("ops.columns.status")}</Th>
            <Th>{t("common.actions")}</Th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((item) => (
            <Tr key={item.id}>
              <Td sticky>
                <bdi dir="ltr" className="font-medium whitespace-nowrap">
                  {item.bookingCode}
                </bdi>
              </Td>
              <Td className="type-numeric font-medium whitespace-nowrap">
                {formatMoney(item.amountHalalas, {
                  locale,
                  currency: item.currency,
                })}
              </Td>
              <Td className="max-w-56">
                <span className="flex flex-col gap-0.5">
                  <Ref value={item.providerRef} />
                  {item.providerChargeRef && (
                    <Ref value={item.providerChargeRef} />
                  )}
                </span>
              </Td>
              <Td className="type-numeric whitespace-nowrap">
                {waitingLabel(t, item.waitingMinutes, locale)}
              </Td>
              <Td>
                <Pill tone="danger">{t("ops.charges.status")}</Pill>
              </Td>
              <Td>
                <OpsReviewActions kind="charge" id={item.id} />
              </Td>
            </Tr>
          ))}
        </tbody>
      </DataTable>
      <OpsPagination
        t={t}
        locale={locale}
        data={data}
        hrefFor={(page) => hrefWith(base, { tab: "charges", page })}
      />
    </>
  );
};
