import { formatDate, formatMoney, formatNumber } from "@workspace/i18n";
import { PayoutStatus } from "@workspace/shared/constants";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { StatusBadge } from "~/modules/common/components/status-badge";
import { getUi } from "~/modules/common/components/ui.server";
import { TurboLink } from "~/modules/common/turbo-link";

import { DataTable, Td, Th, Tr } from "../components/data-table";
import { FilterTabs } from "../components/filter-tabs";
import { Pagination } from "../components/pagination";
import { hrefWith } from "../lib/params";
import { PayoutActions } from "./payout-actions";

import type { PayoutsPage } from "../lib/api";

export const PayoutList = async ({
  data,
  status,
  currentUserId,
}: {
  data: PayoutsPage;
  status: PayoutStatus;
  currentUserId: string;
}) => {
  const { t, i18n } = await getTranslation({ ns: "moderation" });
  const ui = await getUi();
  const locale = i18n.language;
  const base = pathsConfig.admin.payouts;
  const isPending = status === PayoutStatus.PENDING;

  const tabs = Object.values(PayoutStatus).map((key) => ({
    key,
    label: ui.status.payout[key],
    href: hrefWith(base, { status: key }),
    active: status === key,
    count: data.byStatus[key] ?? 0,
  }));

  return (
    <>
      <FilterTabs label={t("payouts.statusFilter")} tabs={tabs} />

      {data.items.length === 0 ? (
        <EmptyState
          title={t("payouts.empty.title")}
          description={t("payouts.empty.description")}
        />
      ) : (
        <DataTable caption={t("payouts.title")}>
          <thead>
            <tr>
              <Th sticky>{t("payouts.columns.host")}</Th>
              <Th>{t("payouts.columns.amount")}</Th>
              <Th>{t("payouts.columns.destination")}</Th>
              <Th>{t("payouts.columns.balance")}</Th>
              <Th>{t("payouts.columns.status")}</Th>
              <Th>{t("payouts.columns.requested")}</Th>
              <Th>
                {isPending
                  ? t("common.actions")
                  : t("payouts.columns.reference")}
              </Th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => {
              const amount = formatMoney(item.amountHalalas, {
                locale,
                currency: item.currency,
              });

              return (
                <Tr key={item.id}>
                  <Td sticky className="min-w-32">
                    <TurboLink
                      href={pathsConfig.admin.users.user(item.hostId)}
                      className="text-primary font-medium underline-offset-4 hover:underline"
                    >
                      {item.hostName}
                    </TurboLink>
                  </Td>
                  <Td className="type-numeric font-medium whitespace-nowrap">
                    {amount}
                  </Td>
                  <Td>
                    <bdi dir="ltr">{item.destinationLabel ?? "—"}</bdi>
                  </Td>
                  <Td className="type-caption text-muted-foreground type-numeric whitespace-nowrap">
                    <span className="block">
                      {t("payouts.available", {
                        amount: formatMoney(item.availableHalalas ?? 0, {
                          locale,
                          currency: item.currency,
                        }),
                      })}
                    </span>
                    <span className="block">
                      {t("payouts.reserved", {
                        amount: formatMoney(item.reservedHalalas ?? 0, {
                          locale,
                          currency: item.currency,
                        }),
                      })}
                    </span>
                  </Td>
                  <Td>
                    <StatusBadge ui={ui} kind="payout" status={item.status} />
                  </Td>
                  <Td className="type-numeric whitespace-nowrap">
                    {formatDate(item.createdAt, { locale })}
                  </Td>
                  <Td>
                    {isPending ? (
                      <PayoutActions
                        id={item.id}
                        hostName={item.hostName}
                        amount={amount}
                        claimedById={item.claimedById}
                        claimedByName={item.claimedByName}
                        currentUserId={currentUserId}
                      />
                    ) : (
                      <span className="flex max-w-56 flex-col gap-0.5">
                        <bdi dir="ltr">{item.providerRef ?? "—"}</bdi>
                        {item.note && (
                          <span className="type-caption text-muted-foreground">
                            {item.note}
                          </span>
                        )}
                      </span>
                    )}
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </DataTable>
      )}

      <Pagination
        page={data.page}
        perPage={data.perPage}
        total={data.total}
        hrefFor={(page) => hrefWith(base, { status, page })}
        labels={{
          previous: t("common.previous"),
          next: t("common.next"),
          summary: t("common.pageSummary", {
            page: formatNumber(data.page, { locale }),
            pages: formatNumber(
              Math.max(1, Math.ceil(data.total / data.perPage)),
              { locale },
            ),
            total: formatNumber(data.total, { locale }),
          }),
        }}
      />
    </>
  );
};
