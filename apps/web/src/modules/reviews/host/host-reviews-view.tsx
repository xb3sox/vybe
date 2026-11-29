import { formatDate, formatNumber } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import {
  PageContainer,
  PageHeader,
} from "~/modules/common/components/headings";
import { Pager, pageNumbers } from "~/modules/common/components/pager";
import { RatingStars } from "~/modules/common/components/rating-stars";
import { getUi } from "~/modules/common/components/ui.server";
import { TurboLink } from "~/modules/common/turbo-link";

import { ReplyForm } from "./reply-form";

import type { HostReviewsData } from "../lib/server";

interface HostReviewsViewProps {
  readonly data: HostReviewsData;
  readonly unreplied: boolean;
  readonly locale: string;
}

const tabClass =
  "type-small inline-flex h-11 items-center rounded-full border px-4 font-medium transition-colors duration-150";

/**
 * `/host/reviews`: the host's inbox of guest reviews, with one public reply per review.
 * The Host slice links here from its navigation.
 */
export const HostReviewsView = async ({
  data,
  unreplied,
  locale,
}: HostReviewsViewProps) => {
  const [{ t }, ui] = await Promise.all([
    getTranslation({ ns: "reviews", locale }),
    getUi(locale),
  ]);
  const isAr = locale === "ar";
  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const base = pathsConfig.host.reviews;
  const tabs = [
    { key: "all", href: base, active: !unreplied },
    { key: "unreplied", href: `${base}?unreplied=true`, active: unreplied },
  ] as const;
  const emptyKey = unreplied ? "host.emptyUnreplied" : "host.empty";

  return (
    <PageContainer>
      <PageHeader
        title={t("host.title")}
        description={
          data.unrepliedCount > 0
            ? t("host.waiting", {
                count: formatNumber(data.unrepliedCount, { locale }),
              })
            : t("host.description")
        }
        after={
          <nav aria-label={t("host.filters")} className="flex gap-2">
            {tabs.map((tab) => (
              <TurboLink
                key={tab.key}
                href={tab.href}
                aria-current={tab.active ? "page" : undefined}
                className={cn(
                  tabClass,
                  tab.active
                    ? "bg-foreground text-background border-transparent"
                    : "hover:bg-accent",
                )}
              >
                {t(`host.${tab.key}`)}
              </TurboLink>
            ))}
          </nav>
        }
      />

      {data.items.length === 0 ? (
        <EmptyState
          icon={<Icons.Star aria-hidden className="size-8" />}
          title={t(`${emptyKey}.title`)}
          description={t(`${emptyKey}.body`)}
        />
      ) : (
        <ul className="flex flex-col gap-4">
          {data.items.map((review) => (
            <li key={review.id}>
              <article className="bg-card flex flex-col gap-3 rounded-xl border p-4 md:p-6">
                <header className="flex flex-col gap-1">
                  <p className="type-small text-muted-foreground">
                    {t("host.on", {
                      title: isAr
                        ? review.experience.titleAr
                        : review.experience.titleEn,
                    })}
                  </p>
                  <p className="type-body text-foreground flex flex-wrap items-center gap-x-3 gap-y-1 font-medium">
                    <bdi>{review.authorName || t("host.guest")}</bdi>
                    <RatingStars
                      ui={ui}
                      rating={review.rating}
                      reviewCount={Number.MAX_SAFE_INTEGER}
                      variant="full"
                      showCount={false}
                    />
                    <time
                      dateTime={review.createdAt}
                      className="type-small text-muted-foreground font-normal"
                    >
                      {formatDate(review.createdAt, {
                        locale,
                        dateStyle: "medium",
                      })}
                    </time>
                  </p>
                </header>
                <p className="type-body text-foreground measure text-pretty whitespace-pre-line">
                  <bdi>{review.comment}</bdi>
                </p>
                {review.hostReply ? (
                  <div className="border-border ms-1 flex flex-col gap-1 border-s-2 ps-4">
                    <p className="type-small text-foreground font-medium">
                      {t("host.reply.yours")}
                    </p>
                    <p className="type-body text-muted-foreground measure text-pretty whitespace-pre-line">
                      <bdi>{review.hostReply}</bdi>
                    </p>
                  </div>
                ) : (
                  <ReplyForm reviewId={review.id} />
                )}
              </article>
            </li>
          ))}
        </ul>
      )}

      <Pager
        page={data.page}
        totalPages={totalPages}
        hrefFor={(page) =>
          `${base}?${unreplied ? "unreplied=true&" : ""}page=${page}`
        }
        labels={{
          nav: t("host.pages"),
          previous: t("host.previous"),
          next: t("host.next"),
          current: t(
            "host.current",
            pageNumbers(data.page, totalPages, locale),
          ),
        }}
      />
    </PageContainer>
  );
};
