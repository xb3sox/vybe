import { formatDate, formatMoney, formatNumber } from "@workspace/i18n";
import { ExperienceStatus } from "@workspace/shared/constants";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { StatusBadge } from "~/modules/common/components/status-badge";
import { getUi } from "~/modules/common/components/ui.server";
import { TurboLink } from "~/modules/common/turbo-link";

import { DataTable, Td, Th, Tr } from "../components/data-table";
import { FilterForm } from "../components/filter-form";
import { FilterTabs } from "../components/filter-tabs";
import { Pagination } from "../components/pagination";
import { Pill } from "../components/pill";
import { pick } from "../lib/format";
import { hrefWith } from "../lib/params";

import type { ListingsPage } from "../lib/api";

const TABS = [
  ExperienceStatus.PENDING,
  ExperienceStatus.APPROVED,
  ExperienceStatus.REJECTED,
  ExperienceStatus.PAUSED,
  ExperienceStatus.DRAFT,
  ExperienceStatus.ARCHIVED,
] as const;

interface ListingListProps {
  readonly data: ListingsPage;
  /** Undefined = all statuses. */
  readonly status: ExperienceStatus | undefined;
  readonly q: string | undefined;
}

export const ListingList = async ({ data, status, q }: ListingListProps) => {
  const { t, i18n } = await getTranslation({ ns: "moderation" });
  const ui = await getUi();
  const locale = i18n.language;
  const base = pathsConfig.admin.listings;
  const statusParam = status ?? "all";
  const allCount = Object.values(data.byStatus).reduce((a, b) => a + b, 0);

  const tabs = [
    ...TABS.map((key) => ({
      key,
      label: ui.status.listing[key],
      href: hrefWith(base, { status: key, q }),
      active: status === key,
      count: data.byStatus[key] ?? 0,
    })),
    {
      key: "all",
      label: t("common.all"),
      href: hrefWith(base, { status: "all", q }),
      active: status === undefined,
      count: allCount,
    },
  ];

  return (
    <>
      <FilterTabs label={t("listings.statusFilter")} tabs={tabs} />
      <FilterForm
        action={base}
        keep={{ status: statusParam }}
        labels={{ apply: t("common.apply"), reset: t("common.reset") }}
        fields={[
          {
            name: "q",
            label: t("common.search"),
            value: q,
            placeholder: t("listings.searchPlaceholder"),
          },
        ]}
      />

      {data.items.length === 0 ? (
        <EmptyState
          title={t("listings.empty.title")}
          description={t("listings.empty.description")}
        />
      ) : (
        <DataTable caption={t("listings.title")}>
          <thead>
            <tr>
              <Th sticky>{t("listings.columns.listing")}</Th>
              <Th>{t("listings.columns.host")}</Th>
              <Th>{t("listings.columns.city")}</Th>
              <Th>{t("listings.columns.price")}</Th>
              <Th>{t("listings.columns.status")}</Th>
              <Th>{t("listings.columns.updated")}</Th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => (
              <Tr key={item.id}>
                <Td sticky className="max-w-64 min-w-40">
                  <TurboLink
                    href={pathsConfig.admin.listing(item.id)}
                    className="text-primary font-medium underline-offset-4 hover:underline"
                  >
                    {pick(locale, item.titleAr, item.titleEn)}
                  </TurboLink>
                </Td>
                <Td>{item.hostName}</Td>
                <Td>{item.city}</Td>
                <Td className="type-numeric whitespace-nowrap">
                  {formatMoney(item.priceHalalas, {
                    locale,
                    currency: item.currency,
                  })}
                </Td>
                <Td>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge ui={ui} kind="listing" status={item.status} />
                    {item.featured && (
                      <Pill tone="success">{t("listings.featuredPill")}</Pill>
                    )}
                  </div>
                </Td>
                <Td className="type-numeric whitespace-nowrap">
                  {formatDate(item.updatedAt, { locale })}
                </Td>
              </Tr>
            ))}
          </tbody>
        </DataTable>
      )}

      <Pagination
        page={data.page}
        perPage={data.perPage}
        total={data.total}
        hrefFor={(page) => hrefWith(base, { status: statusParam, q, page })}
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
