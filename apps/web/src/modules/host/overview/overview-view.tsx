import { formatMoney, formatNumber, formatTime } from "@workspace/i18n";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import {
  PageContainer,
  PageHeader,
  SectionHeading,
} from "~/modules/common/components/headings";
import { StatCard } from "~/modules/common/components/stat-card";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

import { formatDay, titleOf } from "../lib/format";

import type { OverviewData } from "../lib/server";

type Session = OverviewData["todaySessions"][number];

const SessionList = ({
  sessions,
  locale,
  seatsLabel,
  showDate,
}: {
  sessions: Session[];
  locale: string;
  seatsLabel: (session: Session) => string;
  showDate: boolean;
}) => (
  <ul className="flex flex-col gap-3">
    {sessions.map((session) => (
      <li
        key={session.id}
        className="bg-card flex items-center gap-4 rounded-xl border p-4"
      >
        <div className="flex w-20 shrink-0 flex-col">
          <span className="font-heading type-numeric text-foreground text-lg font-semibold">
            {formatTime(session.startsAt, {
              locale,
              timeZone: session.timezone,
            })}
          </span>
          {showDate && (
            <span className="type-caption text-muted-foreground">
              {formatDay(session.startsAt, {
                locale,
                timeZone: session.timezone,
              })}
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="type-title text-foreground truncate">
            {titleOf(session, locale)}
          </p>
          <p className="type-small text-muted-foreground">
            {seatsLabel(session)}
          </p>
        </div>
      </li>
    ))}
  </ul>
);

export const OverviewView = async ({
  overview,
  locale,
}: {
  overview: OverviewData;
  locale: string;
}) => {
  const { t } = await getTranslation({ ns: "host", locale });
  const money = (halalas: number) =>
    formatMoney(halalas, { locale, currency: overview.earnings.currency });
  const href = (path: string) => localePath(locale, path);
  const title = (item: { titleAr: string; titleEn: string }) =>
    titleOf(item, locale);
  const seatsLabel = (session: Session) =>
    t("overview.seats", { booked: session.booked, capacity: session.capacity });

  const { actions } = overview;
  const todo = [
    actions.bookingsToComplete > 0 && {
      key: "complete",
      text: t("overview.actions.complete", {
        count: actions.bookingsToComplete,
      }),
      href: href(`${pathsConfig.host.bookings}?tab=toComplete`),
    },
    ...actions.rejected.map((listing) => ({
      key: `rejected-${listing.id}`,
      text: t("overview.actions.rejected", { title: title(listing) }),
      href: href(pathsConfig.host.listings.edit(listing.id)),
    })),
    actions.drafts > 0 && {
      key: "drafts",
      text: t("overview.actions.drafts", { count: actions.drafts }),
      href: href(pathsConfig.host.listings.index),
    },
    ...actions.liveWithoutSessions.map((listing) => ({
      key: `empty-${listing.id}`,
      text: t("overview.actions.noSessions", { title: title(listing) }),
      href: href(`${pathsConfig.host.calendar}?listing=${listing.id}`),
    })),
    actions.payoutDestinationMissing && {
      key: "iban",
      text: t("overview.actions.iban"),
      href: href(pathsConfig.host.earnings),
    },
  ].filter((item) => !!item);

  const hasListings = overview.listings.total > 0;

  return (
    <PageContainer>
      <PageHeader
        title={t("index.title")}
        description={t("index.description")}
        actions={
          <TurboLink
            href={href(pathsConfig.host.listings.new)}
            className={buttonVariants({ className: "min-h-11" })}
          >
            <Icons.Plus aria-hidden />
            {t("listings.new")}
          </TurboLink>
        }
      />

      {!hasListings ? (
        <EmptyState
          size="lg"
          title={t("overview.empty.title")}
          description={t("overview.empty.description")}
          action={
            <TurboLink
              href={href(pathsConfig.host.listings.new)}
              className={buttonVariants({ size: "lg", className: "min-h-12" })}
            >
              {t("overview.empty.action")}
            </TurboLink>
          }
        />
      ) : (
        <>
          <section aria-label={t("overview.stats")}>
            <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <li className="col-span-2 sm:col-span-1">
                <StatCard
                  label={t("earnings.available")}
                  value={money(overview.earnings.availableHalalas)}
                  hint={t("overview.availableHint")}
                  icon={<Icons.Wallet />}
                />
              </li>
              <li className="col-span-2 sm:col-span-1">
                <StatCard
                  label={t("earnings.upcoming")}
                  value={money(overview.earnings.upcomingHalalas)}
                  hint={t("overview.upcomingHint")}
                  icon={<Icons.ClockFading />}
                />
              </li>
              <li>
                <StatCard
                  label={t("overview.upcomingGuests")}
                  value={formatNumber(overview.upcomingGuests, { locale })}
                  hint={t("overview.bookingsCount", {
                    count: overview.upcomingBookings,
                  })}
                  icon={<Icons.UsersRound />}
                />
              </li>
              <li>
                <StatCard
                  label={t("overview.liveListings")}
                  value={formatNumber(overview.listings.live, { locale })}
                  hint={t("overview.listingsHint", {
                    pending: overview.listings.pending,
                    draft: overview.listings.draft,
                  })}
                  icon={<Icons.Compass />}
                />
              </li>
            </ul>
          </section>

          {todo.length > 0 && (
            <section
              className="flex flex-col gap-4"
              aria-labelledby="host-todo"
            >
              <SectionHeading
                as="h2"
                headingId="host-todo"
                title={t("overview.actions.title")}
              />
              <ul className="flex flex-col gap-2">
                {todo.map((item) => (
                  <li key={item.key}>
                    <TurboLink
                      href={item.href}
                      className="bg-accent/50 hover:bg-accent text-foreground flex min-h-14 items-center justify-between gap-3 rounded-xl border px-4 py-3 transition-colors duration-150"
                    >
                      <span className="type-body">{item.text}</span>
                      <Icons.ChevronRight
                        aria-hidden
                        className="text-muted-foreground size-5 shrink-0 rtl:rotate-180"
                      />
                    </TurboLink>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="flex flex-col gap-4" aria-labelledby="host-today">
            <SectionHeading
              headingId="host-today"
              title={t("overview.today.title")}
              description={formatDay(new Date(), { locale, long: true })}
            />
            {overview.todaySessions.length > 0 ? (
              <SessionList
                sessions={overview.todaySessions}
                locale={locale}
                seatsLabel={seatsLabel}
                showDate={false}
              />
            ) : (
              <p className="type-body text-muted-foreground">
                {t("overview.today.empty")}
              </p>
            )}
          </section>

          <section className="flex flex-col gap-4" aria-labelledby="host-next">
            <SectionHeading
              headingId="host-next"
              title={t("overview.next.title")}
              action={
                <TurboLink
                  href={href(pathsConfig.host.calendar)}
                  className={buttonVariants({
                    variant: "ghost",
                    className: "min-h-11",
                  })}
                >
                  {t("overview.next.open")}
                </TurboLink>
              }
            />
            {overview.upcomingSessions.length > 0 ? (
              <SessionList
                sessions={overview.upcomingSessions}
                locale={locale}
                seatsLabel={seatsLabel}
                showDate
              />
            ) : (
              <p className="type-body text-muted-foreground">
                {t("overview.next.empty")}
              </p>
            )}
          </section>
        </>
      )}
    </PageContainer>
  );
};
