import { formatNumber } from "@workspace/i18n";

import { Pagination } from "../components/pagination";

import type { TFunction } from "@workspace/i18n";

/** Operations tabs (one list each); `tab` in the URL. */
export const OPS_TABS = ["refunds", "charges", "jobs", "emails"] as const;
export type OpsTab = (typeof OPS_TABS)[number];

const HOUR_MINUTES = 60;
const DAY_MINUTES = 24 * HOUR_MINUTES;

/** "45 min", "5 h", "3 d" — how long an item has been waiting. */
export const waitingLabel = (
  t: TFunction<"moderation">,
  minutes: number,
  locale: string,
) => {
  if (minutes < HOUR_MINUTES) {
    return t("ops.age.minutes", { value: formatNumber(minutes, { locale }) });
  }
  if (minutes < 2 * DAY_MINUTES) {
    return t("ops.age.hours", {
      value: formatNumber(Math.floor(minutes / HOUR_MINUTES), { locale }),
    });
  }
  return t("ops.age.days", {
    value: formatNumber(Math.floor(minutes / DAY_MINUTES), { locale }),
  });
};

/** Duration of a job run: "850 ms", "12 s", "3 min". */
export const durationLabel = (ms: number, locale: string) => {
  const unit = (value: number, name: "millisecond" | "second" | "minute") =>
    new Intl.NumberFormat(locale, {
      style: "unit",
      unit: name,
      unitDisplay: "short",
      maximumFractionDigits: 1,
    }).format(value);

  if (ms < 1000) return unit(ms, "millisecond");
  if (ms < 60_000) return unit(ms / 1000, "second");
  return unit(ms / 60_000, "minute");
};

export const OpsPagination = ({
  t,
  locale,
  data,
  hrefFor,
}: {
  readonly t: TFunction<"moderation">;
  readonly locale: string;
  readonly data: { page: number; perPage: number; total: number };
  readonly hrefFor: (page: number) => string;
}) => (
  <Pagination
    page={data.page}
    perPage={data.perPage}
    total={data.total}
    hrefFor={hrefFor}
    labels={{
      previous: t("common.previous"),
      next: t("common.next"),
      summary: t("common.pageSummary", {
        page: formatNumber(data.page, { locale }),
        pages: formatNumber(Math.max(1, Math.ceil(data.total / data.perPage)), {
          locale,
        }),
        total: formatNumber(data.total, { locale }),
      }),
    }}
  />
);
