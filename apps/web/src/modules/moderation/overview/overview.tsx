import { formatMoney, formatNumber } from "@workspace/i18n";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { SectionHeading } from "~/modules/common/components/headings";
import { StatCard } from "~/modules/common/components/stat-card";
import { TurboLink } from "~/modules/common/turbo-link";

import type { Overview } from "../lib/api";

interface Period {
  readonly newUsers: number;
  readonly bookings: number;
  readonly gmvHalalas: number;
}

const PeriodStats = ({
  title,
  period,
  locale,
  labels,
}: {
  readonly title: string;
  readonly period: Period;
  readonly locale: string;
  readonly labels: { users: string; bookings: string; gmv: string };
}) => (
  <section className="flex flex-col gap-4" aria-label={title}>
    <SectionHeading as="h3" title={title} />
    <div className="grid gap-4 sm:grid-cols-3">
      <StatCard
        label={labels.users}
        value={formatNumber(period.newUsers, { locale })}
        icon={<Icons.UsersRound />}
      />
      <StatCard
        label={labels.bookings}
        value={formatNumber(period.bookings, { locale })}
        icon={<Icons.CalendarDays />}
      />
      <StatCard
        label={labels.gmv}
        value={formatMoney(period.gmvHalalas, { locale })}
        icon={<Icons.TrendingUp />}
      />
    </div>
  </section>
);

const QueueCard = ({
  href,
  ...props
}: { readonly href: string } & React.ComponentProps<typeof StatCard>) => (
  <TurboLink
    href={href}
    className="focus-visible:ring-ring/50 rounded-xl transition-opacity outline-none hover:opacity-90 focus-visible:ring-[3px]"
  >
    <StatCard className="h-full" {...props} />
  </TurboLink>
);

/** The numbers an admin checks first: queues that need a decision, then 7 and 30 day trends. */
export const OverviewContent = async ({ data }: { data: Overview }) => {
  const { t, i18n } = await getTranslation({ ns: "moderation" });
  const locale = i18n.language;
  const labels = {
    users: t("overview.newUsers"),
    bookings: t("overview.bookings"),
    gmv: t("overview.gmv"),
  };

  return (
    <>
      <section className="flex flex-col gap-4" aria-labelledby="queues">
        <SectionHeading
          headingId="queues"
          title={t("overview.queues")}
          description={t("overview.queuesHint")}
        />
        <div className="grid gap-4 sm:grid-cols-3">
          <QueueCard
            href={`${pathsConfig.admin.listings}?status=PENDING`}
            label={t("overview.pendingListings")}
            value={formatNumber(data.pendingListings, { locale })}
            icon={<Icons.Compass />}
            hint={t("overview.reviewNow")}
          />
          <QueueCard
            href={pathsConfig.admin.reports}
            label={t("overview.openReports")}
            value={formatNumber(data.openReports, { locale })}
            icon={<Icons.AlertTriangle />}
            hint={t("overview.reviewNow")}
          />
          <QueueCard
            href={pathsConfig.admin.payouts}
            label={t("overview.pendingPayouts")}
            value={formatNumber(data.pendingPayouts, { locale })}
            icon={<Icons.HandCoins />}
            hint={t("overview.payoutsTotal", {
              amount: formatMoney(data.pendingPayoutsHalalas, { locale }),
            })}
          />
        </div>
      </section>
      <PeriodStats
        title={t("overview.last7")}
        period={data.last7}
        locale={locale}
        labels={labels}
      />
      <PeriodStats
        title={t("overview.last30")}
        period={data.last30}
        locale={locale}
        labels={labels}
      />
    </>
  );
};
