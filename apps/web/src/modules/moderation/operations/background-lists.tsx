import { formatDateTime, formatNumber } from "@workspace/i18n";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";

import { DataTable, Td, Th, Tr } from "../components/data-table";
import { FilterTabs } from "../components/filter-tabs";
import { Pill } from "../components/pill";
import { hrefWith } from "../lib/params";
import { RetryEmailAction } from "./ops-actions";
import { durationLabel, OpsPagination } from "./ops-shared";

import type { PillTone } from "../components/pill";
import type { OpsEmailsPage, OpsJobsPage, OpsSummary } from "../lib/api";

const base = pathsConfig.admin.operations;

const RESULT_TONE: Record<string, PillTone> = {
  ok: "success",
  failed: "danger",
  running: "quiet",
};

/** Error text from a job or the mail provider: shown as-is, in LTR order. */
const ErrorText = ({ value }: { readonly value: string | null }) =>
  value ? (
    <bdi dir="ltr" className="type-caption text-destructive line-clamp-3">
      {value}
    </bdi>
  ) : (
    <span className="text-muted-foreground">—</span>
  );

/** Scheduled job runs, newest first (read-only). */
export const JobRunList = async ({ data }: { data: OpsJobsPage }) => {
  const { t, i18n } = await getTranslation({ ns: "moderation" });
  const locale = i18n.language;

  if (data.items.length === 0) {
    return (
      <>
        <EmptyState
          title={t("ops.jobs.empty.title")}
          description={t("ops.jobs.empty.description")}
        />
        {/* Past the last page (e.g. its last row was resolved): a way back. */}
        {data.page > 1 && (
          <OpsPagination
            t={t}
            locale={locale}
            data={data}
            hrefFor={(page) => hrefWith(base, { tab: "jobs", page })}
          />
        )}
      </>
    );
  }

  return (
    <>
      <DataTable caption={t("ops.tabs.jobs")}>
        <thead>
          <tr>
            <Th sticky>{t("ops.columns.job")}</Th>
            <Th>{t("ops.columns.started")}</Th>
            <Th>{t("ops.columns.duration")}</Th>
            <Th>{t("ops.columns.result")}</Th>
            <Th>{t("ops.columns.error")}</Th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((item) => (
            <Tr key={item.id}>
              <Td sticky>
                <bdi dir="ltr" className="font-medium">
                  {item.name}
                </bdi>
              </Td>
              <Td className="type-numeric whitespace-nowrap">
                {formatDateTime(item.startedAt, { locale })}
              </Td>
              <Td className="type-numeric whitespace-nowrap">
                {item.durationMs === null
                  ? "—"
                  : durationLabel(item.durationMs, locale)}
              </Td>
              <Td>
                <Pill tone={RESULT_TONE[item.result] ?? "neutral"}>
                  {t(`ops.jobs.result.${item.result}`)}
                </Pill>
              </Td>
              <Td className="max-w-72">
                <ErrorText value={item.error} />
              </Td>
            </Tr>
          ))}
        </tbody>
      </DataTable>
      <OpsPagination
        t={t}
        locale={locale}
        data={data}
        hrefFor={(page) => hrefWith(base, { tab: "jobs", page })}
      />
    </>
  );
};

/** Email outbox rows that failed or are still queued. Recipients come masked from the API. */
export const EmailOutboxList = async ({
  data,
  status,
  counts,
}: {
  data: OpsEmailsPage;
  status: "FAILED" | "PENDING";
  counts: OpsSummary["emails"];
}) => {
  const { t, i18n } = await getTranslation({ ns: "moderation" });
  const locale = i18n.language;
  const isFailed = status === "FAILED";

  const tabs = (["FAILED", "PENDING"] as const).map((key) => ({
    key,
    label: t(`ops.emails.status.${key}`),
    href: hrefWith(base, { tab: "emails", status: key }),
    active: status === key,
    count: key === "FAILED" ? counts.failed : counts.pending,
  }));

  return (
    <>
      <FilterTabs label={t("ops.emails.statusFilter")} tabs={tabs} />
      {data.items.length === 0 ? (
        <EmptyState
          title={t(`ops.emails.empty.${status}.title`)}
          description={t(`ops.emails.empty.${status}.description`)}
        />
      ) : (
        <DataTable caption={t("ops.tabs.emails")}>
          <thead>
            <tr>
              <Th sticky>{t("ops.columns.template")}</Th>
              <Th>{t("ops.columns.recipient")}</Th>
              <Th>{t("ops.columns.attempts")}</Th>
              <Th>{t("ops.columns.lastError")}</Th>
              <Th>{t("ops.columns.created")}</Th>
              {isFailed && <Th>{t("common.actions")}</Th>}
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => (
              <Tr key={item.id}>
                <Td sticky>
                  <bdi dir="ltr" className="block font-medium">
                    {item.template}
                  </bdi>
                  {item.status === "SENDING" && (
                    <span className="type-caption text-muted-foreground">
                      {t("ops.emails.sending")}
                    </span>
                  )}
                </Td>
                <Td>
                  <bdi dir="ltr">{item.recipient}</bdi>
                </Td>
                <Td className="type-numeric">
                  {formatNumber(item.attempts, { locale })}
                </Td>
                <Td className="max-w-72">
                  <ErrorText value={item.lastError} />
                </Td>
                <Td className="type-numeric whitespace-nowrap">
                  {formatDateTime(item.createdAt, { locale })}
                </Td>
                {isFailed && (
                  <Td>
                    {item.canRetry ? (
                      <RetryEmailAction id={item.id} />
                    ) : (
                      <span className="type-caption text-muted-foreground flex max-w-48 flex-col gap-0.5">
                        <span className="text-foreground font-medium">
                          {t("ops.emails.maybeDelivered")}
                        </span>
                        {t("ops.emails.maybeDeliveredHint")}
                      </span>
                    )}
                  </Td>
                )}
              </Tr>
            ))}
          </tbody>
        </DataTable>
      )}
      <OpsPagination
        t={t}
        locale={locale}
        data={data}
        hrefFor={(page) => hrefWith(base, { tab: "emails", status, page })}
      />
    </>
  );
};
