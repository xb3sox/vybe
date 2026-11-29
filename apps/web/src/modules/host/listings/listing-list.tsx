import Image from "next/image";

import { getCityLabel } from "@workspace/api/lib/host";
import { formatMoney } from "@workspace/i18n";
import { ExperienceStatus } from "@workspace/shared/constants";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { EmptyState } from "~/modules/common/components/empty-state";
import { ImagePlaceholder } from "~/modules/common/components/image-placeholder";
import { StatusBadge } from "~/modules/common/components/status-badge";
import { TurboLink } from "~/modules/common/turbo-link";
import {
  getExperienceImageUrl,
  localePath,
} from "~/modules/experiences/lib/links";

import { titleOf } from "../lib/format";
import { ListingActions } from "./listing-actions";

import type { ListingsData } from "../lib/server";
import type { UiLabels } from "~/modules/common/components/ui-labels";

export const ListingList = async ({
  listings,
  locale,
  ui,
}: {
  listings: ListingsData;
  locale: string;
  ui: UiLabels;
}) => {
  const { t } = await getTranslation({ ns: "host", locale });
  const href = (path: string) => localePath(locale, path);

  if (listings.length === 0) {
    return (
      <EmptyState
        size="lg"
        title={t("listings.empty.title")}
        description={t("listings.empty.description")}
        action={
          <TurboLink
            href={href(pathsConfig.host.listings.new)}
            className={buttonVariants({ size: "lg", className: "min-h-12" })}
          >
            {t("listings.new")}
          </TurboLink>
        }
      />
    );
  }

  return (
    <ul className="flex flex-col gap-3">
      {listings.map((listing) => {
        const isLive = listing.status === ExperienceStatus.APPROVED;
        const note =
          listing.status === ExperienceStatus.REJECTED
            ? (listing.rejectionNote ?? t("listings.rejectedNote"))
            : listing.status === ExperienceStatus.PENDING
              ? t("listings.pendingNote")
              : listing.status === ExperienceStatus.DRAFT
                ? t("listings.draftNote")
                : isLive && listing.upcomingSlots === 0
                  ? t("listings.noSessionsNote")
                  : null;

        return (
          <li
            key={listing.id}
            className="bg-card flex flex-col gap-3 rounded-xl border p-3 md:p-4"
          >
            <div className="flex gap-4">
              <div className="bg-secondary relative size-20 shrink-0 overflow-hidden rounded-lg md:size-24">
                {listing.image ? (
                  <Image
                    src={getExperienceImageUrl(listing.image)}
                    alt=""
                    fill
                    sizes="96px"
                    className="object-cover"
                  />
                ) : (
                  <ImagePlaceholder
                    seed={listing.id}
                    label={ui.image.placeholder}
                    className="size-full"
                  />
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="type-title text-foreground line-clamp-2">
                    {titleOf(listing, locale)}
                  </h2>
                  <StatusBadge ui={ui} kind="listing" status={listing.status} />
                </div>
                <p className="type-small text-muted-foreground flex flex-wrap gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1">
                    <Icons.MapPin aria-hidden className="size-4" />
                    {getCityLabel(listing.city, locale)}
                  </span>
                  <span className="type-numeric">
                    {formatMoney(listing.priceHalalas, {
                      locale,
                      currency: listing.currency,
                    })}
                  </span>
                  <span>
                    {t("listings.sessions", { count: listing.upcomingSlots })}
                  </span>
                </p>
                {note && (
                  <p className="type-small text-foreground text-pretty">
                    {note}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1 border-t pt-2">
              <TurboLink
                href={href(pathsConfig.host.listings.edit(listing.id))}
                className={buttonVariants({
                  variant: "ghost",
                  className: "min-h-11",
                })}
              >
                {listing.status === ExperienceStatus.DRAFT
                  ? t("listings.continue")
                  : t("listings.edit")}
              </TurboLink>
              <TurboLink
                href={href(
                  `${pathsConfig.host.calendar}?listing=${listing.id}`,
                )}
                className={buttonVariants({
                  variant: "ghost",
                  className: "min-h-11",
                })}
              >
                {t("listings.addSessions")}
              </TurboLink>
              {isLive && (
                <TurboLink
                  href={href(pathsConfig.experiences.experience(listing.slug))}
                  className={buttonVariants({
                    variant: "ghost",
                    className: "min-h-11",
                  })}
                >
                  {t("listings.view")}
                </TurboLink>
              )}
              <ListingActions
                id={listing.id}
                version={listing.version}
                status={listing.status}
                isLocked={listing.suspendedByAdmin}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
};
