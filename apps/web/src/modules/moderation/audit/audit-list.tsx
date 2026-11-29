import { formatDateTime, formatNumber } from "@workspace/i18n";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";

import { DataTable, Td, Th, Tr } from "../components/data-table";
import { FilterForm } from "../components/filter-form";
import { Pagination } from "../components/pagination";
import { hrefWith } from "../lib/params";

import type { AuditPage } from "../lib/api";

export interface AuditFilters {
  readonly actor?: string;
  readonly action?: string;
  readonly targetType?: string;
  readonly targetId?: string;
  readonly from?: string;
  readonly to?: string;
}

const TARGET_TYPES = [
  "experience",
  "user",
  "report",
  "payout",
  "post",
  "review",
] as const;

/** `reason: spam, to: PAUSED` as one compact line (values only, no raw JSON). */
const summarize = (metadata: Record<string, unknown>) =>
  Object.entries(metadata)
    .filter(
      ([, value]) => value !== null && value !== undefined && value !== "",
    )
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join(" · ");

export const AuditList = async ({
  data,
  filters,
}: {
  data: AuditPage;
  filters: AuditFilters;
}) => {
  const { t, i18n } = await getTranslation({ ns: "moderation" });
  const locale = i18n.language;
  const base = pathsConfig.admin.audit;

  return (
    <>
      <FilterForm
        action={base}
        labels={{ apply: t("common.apply"), reset: t("common.reset") }}
        fields={[
          {
            name: "actor",
            label: t("audit.filters.actor"),
            value: filters.actor,
            placeholder: t("audit.filters.actorPlaceholder"),
          },
          {
            name: "action",
            label: t("audit.filters.action"),
            value: filters.action,
            placeholder: "payout.approve",
          },
          {
            name: "targetType",
            label: t("audit.filters.targetType"),
            type: "select",
            value: filters.targetType,
            options: [
              { value: "", label: t("common.all") },
              ...TARGET_TYPES.map((value) => ({
                value,
                label: t(`audit.targets.${value}`),
              })),
            ],
          },
          {
            name: "targetId",
            label: t("audit.filters.targetId"),
            value: filters.targetId,
          },
          {
            name: "from",
            label: t("audit.filters.from"),
            type: "date",
            value: filters.from,
          },
          {
            name: "to",
            label: t("audit.filters.to"),
            type: "date",
            value: filters.to,
          },
        ]}
      />

      {data.items.length === 0 ? (
        <EmptyState
          title={t("audit.empty.title")}
          description={t("audit.empty.description")}
        />
      ) : (
        <DataTable caption={t("audit.title")}>
          <thead>
            <tr>
              <Th sticky>{t("audit.columns.time")}</Th>
              <Th>{t("audit.columns.actor")}</Th>
              <Th>{t("audit.columns.action")}</Th>
              <Th>{t("audit.columns.target")}</Th>
              <Th>{t("audit.columns.details")}</Th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => (
              <Tr key={item.id}>
                <Td sticky className="type-numeric whitespace-nowrap">
                  {formatDateTime(item.createdAt, { locale })}
                </Td>
                <Td>{item.actorName}</Td>
                <Td>
                  <code
                    dir="ltr"
                    className="type-caption bg-muted rounded px-1.5 py-0.5"
                  >
                    {item.action}
                  </code>
                </Td>
                <Td className="type-caption">
                  <bdi dir="ltr">
                    {item.targetType}:{item.targetId.slice(0, 12)}
                  </bdi>
                </Td>
                <Td className="type-caption text-muted-foreground max-w-96 min-w-56 break-words">
                  {summarize(item.metadata)}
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
        hrefFor={(page) => hrefWith(base, { ...filters, page })}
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
