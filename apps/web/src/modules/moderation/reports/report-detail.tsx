import { formatDateTime } from "@workspace/i18n";
import { ReportStatus, ReportTargetType } from "@workspace/shared/constants";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { TurboLink } from "~/modules/common/turbo-link";

import { DetailList, Panel } from "../components/detail-list";
import { Pill } from "../components/pill";
import { pick } from "../lib/format";
import { ReportStatusPill } from "./pills";
import { ResolveReport } from "./resolve-report";

import type { ReportDetail as Report } from "../lib/api";

const REMOVABLE = new Set<string>([
  ReportTargetType.EXPERIENCE,
  ReportTargetType.POST,
  ReportTargetType.REVIEW,
]);

/** The report, the thing it points at, and the decision form. */
export const ReportDetail = async ({ report }: { report: Report }) => {
  const { t, i18n } = await getTranslation({ ns: "moderation" });
  const locale = i18n.language;
  const { target } = report;
  const isOpen = report.status === ReportStatus.OPEN;

  const targetLink =
    target.exists && target.type === ReportTargetType.EXPERIENCE
      ? pathsConfig.admin.listing(target.id)
      : target.exists && target.type === ReportTargetType.USER
        ? pathsConfig.admin.users.user(target.id)
        : null;

  return (
    <div className="flex flex-col gap-6">
      <Panel title={t("reports.detail.report")}>
        <div className="flex flex-wrap items-center gap-3">
          <ReportStatusPill
            status={report.status}
            label={t(`labels.reportStatus.${report.status}`)}
          />
          <Pill tone="neutral">{t(`labels.target.${report.targetType}`)}</Pill>
          {report.reportsOnTarget > 1 && (
            <span className="type-caption text-muted-foreground">
              {t("reports.detail.reportsOnTarget", {
                count: report.reportsOnTarget,
              })}
            </span>
          )}
        </div>
        <DetailList
          items={[
            { label: t("reports.columns.reason"), value: report.reason },
            { label: t("reports.detail.details"), value: report.details },
            {
              label: t("reports.columns.reporter"),
              value: (
                <TurboLink
                  href={pathsConfig.admin.users.user(report.reporterId)}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {report.reporterName}
                </TurboLink>
              ),
            },
            {
              label: t("reports.columns.date"),
              value: formatDateTime(report.createdAt, { locale }),
            },
          ]}
        />
      </Panel>

      <Panel
        title={t("reports.detail.context")}
        description={t("reports.detail.contextHint")}
      >
        {target.exists ? (
          <>
            <DetailList
              items={[
                {
                  label: t("reports.columns.type"),
                  value: t(`labels.target.${target.type}`),
                },
                {
                  label: t("reports.detail.subject"),
                  value: targetLink ? (
                    <TurboLink
                      href={targetLink}
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      {pick(locale, target.titleAr, target.titleEn)}
                    </TurboLink>
                  ) : (
                    pick(locale, target.titleAr, target.titleEn)
                  ),
                },
                {
                  label: t("reports.detail.owner"),
                  value:
                    target.ownerId && target.ownerName ? (
                      <TurboLink
                        href={pathsConfig.admin.users.user(target.ownerId)}
                        className="text-primary underline-offset-4 hover:underline"
                      >
                        {target.ownerName}
                      </TurboLink>
                    ) : null,
                },
                {
                  label: t("reports.detail.visibility"),
                  value:
                    target.hidden === null
                      ? null
                      : target.hidden
                        ? t("reports.detail.hidden")
                        : t("reports.detail.visible"),
                },
              ]}
            />
            {target.excerpt && (
              <blockquote
                dir="auto"
                className="bg-muted/40 type-body text-foreground rounded-lg border p-4 wrap-anywhere whitespace-pre-line"
              >
                {target.excerpt}
              </blockquote>
            )}
          </>
        ) : (
          <p className="type-small text-muted-foreground">
            {t("reports.targetGone")}
          </p>
        )}
      </Panel>

      <Panel title={t("reports.detail.decision")}>
        {isOpen ? (
          <ResolveReport
            id={report.id}
            targetType={report.targetType}
            canRemove={target.exists && REMOVABLE.has(report.targetType)}
          />
        ) : (
          <DetailList
            items={[
              {
                label: t("reports.detail.resolvedBy"),
                value: report.resolvedByName,
              },
              {
                label: t("reports.detail.resolvedAt"),
                value: report.resolvedAt
                  ? formatDateTime(report.resolvedAt, { locale })
                  : null,
              },
              {
                label: t("reports.detail.resolution"),
                value: report.resolutionNote,
              },
            ]}
          />
        )}
      </Panel>
    </div>
  );
};
