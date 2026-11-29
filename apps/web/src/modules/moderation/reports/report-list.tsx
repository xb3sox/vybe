import { formatDate, formatNumber } from "@workspace/i18n";
import { ReportStatus, ReportTargetType } from "@workspace/shared/constants";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { TurboLink } from "~/modules/common/turbo-link";

import { DataTable, Td, Th, Tr } from "../components/data-table";
import { FilterTabs } from "../components/filter-tabs";
import { Pagination } from "../components/pagination";
import { pick } from "../lib/format";
import { REPORT_STATUSES } from "../lib/labels";
import { hrefWith } from "../lib/params";
import { ReportStatusPill } from "./pills";

import type { ReportsPage } from "../lib/api";

interface ReportListProps {
  readonly data: ReportsPage;
  readonly status: ReportStatus;
  readonly targetType: ReportTargetType | undefined;
}

export const ReportList = async ({
  data,
  status,
  targetType,
}: ReportListProps) => {
  const { t, i18n } = await getTranslation({ ns: "moderation" });
  const locale = i18n.language;
  const base = pathsConfig.admin.reports;
  const inStatus = Object.values(data.byType).reduce((a, b) => a + b, 0);

  const statusTabs = REPORT_STATUSES.map((key) => ({
    key,
    label: t(`labels.reportStatus.${key}`),
    href: hrefWith(base, { status: key, targetType }),
    active: status === key,
  }));

  const typeTabs = [
    {
      key: "all",
      label: t("common.all"),
      href: hrefWith(base, { status }),
      active: targetType === undefined,
      count: inStatus,
    },
    ...Object.values(ReportTargetType).map((key) => ({
      key,
      label: t(`labels.target.${key}`),
      href: hrefWith(base, { status, targetType: key }),
      active: targetType === key,
      count: data.byType[key] ?? 0,
    })),
  ];

  return (
    <>
      <FilterTabs label={t("reports.statusFilter")} tabs={statusTabs} />
      <FilterTabs label={t("reports.typeFilter")} tabs={typeTabs} />

      {data.items.length === 0 ? (
        <EmptyState
          title={t("reports.empty.title")}
          description={t("reports.empty.description")}
        />
      ) : (
        <DataTable caption={t("reports.title")}>
          <thead>
            <tr>
              <Th sticky>{t("reports.columns.reason")}</Th>
              <Th>{t("reports.columns.type")}</Th>
              <Th>{t("reports.columns.target")}</Th>
              <Th>{t("reports.columns.reporter")}</Th>
              <Th>{t("reports.columns.status")}</Th>
              <Th>{t("reports.columns.date")}</Th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => (
              <Tr key={item.id}>
                <Td sticky className="max-w-56 min-w-36">
                  <TurboLink
                    href={pathsConfig.admin.report(item.id)}
                    className="text-primary font-medium underline-offset-4 hover:underline"
                  >
                    {item.reason}
                  </TurboLink>
                </Td>
                <Td>{t(`labels.target.${item.targetType}`)}</Td>
                <Td className="max-w-64">
                  {item.target.exists ? (
                    <span dir="auto" className="line-clamp-2">
                      {item.target.excerpt ??
                        pick(locale, item.target.titleAr, item.target.titleEn)}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">
                      {t("reports.targetGone")}
                    </span>
                  )}
                </Td>
                <Td>{item.reporterName}</Td>
                <Td>
                  <ReportStatusPill
                    status={item.status}
                    label={t(`labels.reportStatus.${item.status}`)}
                  />
                </Td>
                <Td className="type-numeric whitespace-nowrap">
                  {formatDate(item.createdAt, { locale })}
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
        hrefFor={(page) => hrefWith(base, { status, targetType, page })}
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
