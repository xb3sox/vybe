import { formatDate, formatNumber } from "@workspace/i18n";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { TurboLink } from "~/modules/common/turbo-link";

import { DataTable, Td, Th, Tr } from "../components/data-table";
import { FilterTabs } from "../components/filter-tabs";
import { Pagination } from "../components/pagination";
import { Pill } from "../components/pill";
import { pick } from "../lib/format";
import { hrefWith } from "../lib/params";
import { ContentAction } from "./content-action";

import type { ContentPage } from "../lib/api";

type Kind = "post" | "review";

interface ContentListProps {
  readonly data: ContentPage;
  readonly kind: Kind;
  readonly hidden: "true" | "false" | undefined;
}

export const ContentList = async ({ data, kind, hidden }: ContentListProps) => {
  const { t, i18n } = await getTranslation({ ns: "moderation" });
  const locale = i18n.language;
  const base = pathsConfig.admin.content;

  const kindTabs = (["post", "review"] as const).map((key) => ({
    key,
    label: t(`content.kinds.${key}`),
    href: hrefWith(base, { kind: key, hidden }),
    active: kind === key,
  }));
  const visibilityTabs = [
    { key: "all", value: undefined, label: t("common.all") },
    { key: "false", value: "false", label: t("content.visible") },
    { key: "true", value: "true", label: t("content.hidden") },
  ].map((tab) => ({
    key: tab.key,
    label: tab.label,
    href: hrefWith(base, { kind, hidden: tab.value }),
    active: hidden === tab.value,
  }));

  return (
    <>
      <FilterTabs label={t("content.kindFilter")} tabs={kindTabs} />
      <FilterTabs label={t("content.visibilityFilter")} tabs={visibilityTabs} />

      {data.items.length === 0 ? (
        <EmptyState
          title={t("content.empty.title")}
          description={t("content.empty.description")}
        />
      ) : (
        <DataTable caption={t(`content.kinds.${kind}`)}>
          <thead>
            <tr>
              <Th sticky>{t("content.columns.content")}</Th>
              <Th>{t("content.columns.author")}</Th>
              <Th>
                {kind === "post"
                  ? t("content.columns.community")
                  : t("content.columns.listing")}
              </Th>
              <Th>{t("content.columns.reports")}</Th>
              <Th>{t("content.columns.status")}</Th>
              <Th>{t("content.columns.date")}</Th>
              <Th>
                <span className="sr-only">{t("common.actions")}</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => (
              <Tr key={item.id}>
                <Td sticky className="max-w-72 min-w-44">
                  {item.rating !== null && (
                    <span className="type-caption text-muted-foreground type-numeric block">
                      {t("content.rating", { rating: item.rating })}
                    </span>
                  )}
                  <span dir="auto" className="line-clamp-3 wrap-anywhere">
                    {item.body}
                  </span>
                </Td>
                <Td>
                  <TurboLink
                    href={pathsConfig.admin.users.user(item.authorId)}
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    {item.authorName}
                  </TurboLink>
                </Td>
                <Td className="max-w-48">
                  {kind === "post"
                    ? pick(locale, item.communityNameAr, item.communityNameEn)
                    : pick(locale, item.titleAr, item.titleEn)}
                </Td>
                <Td className="type-numeric">
                  {item.openReports > 0 ? (
                    <Pill tone="warning">
                      {formatNumber(item.openReports, { locale })}
                    </Pill>
                  ) : (
                    "—"
                  )}
                </Td>
                <Td>
                  <Pill tone={item.hidden ? "danger" : "success"}>
                    {item.hidden ? t("content.hidden") : t("content.visible")}
                  </Pill>
                </Td>
                <Td className="type-numeric whitespace-nowrap">
                  {formatDate(item.createdAt, { locale })}
                </Td>
                <Td>
                  <ContentAction
                    kind={kind}
                    id={item.id}
                    hidden={item.hidden}
                  />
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
        hrefFor={(page) => hrefWith(base, { kind, hidden, page })}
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
