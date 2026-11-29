"use client";

import Image from "next/image";
import { useState } from "react";

import { formatDate, formatTime, useTranslation } from "@workspace/i18n";
import { DEFAULT_TIMEZONE } from "@workspace/shared/constants";
import { cn } from "@workspace/ui";
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui-web/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui-web/dropdown-menu";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { ImagePlaceholder } from "~/modules/common/components/image-placeholder";
import { StatusBadge } from "~/modules/common/components/status-badge";
import { useUi } from "~/modules/common/components/use-ui";
import { TurboLink } from "~/modules/common/turbo-link";
import { getExperienceImageUrl } from "~/modules/experiences/lib/links";

import { BlockDialog } from "./block-dialog";

import type { ThreadData } from "./lib/server";

/**
 * Top of a conversation: who I am talking to, what it is about (listing card with the booking
 * status when there is one) and the block menu. On a phone it carries the way back to the list.
 */
export const ThreadHeader = ({
  thread,
  blockedByMe,
  onUnblock,
  onBlocked,
}: {
  thread: ThreadData;
  blockedByMe: boolean;
  onUnblock: () => void;
  onBlocked: () => void;
}) => {
  const { t, i18n } = useTranslation("messages");
  const ui = useUi();
  const locale = i18n.language;
  const [blocking, setBlocking] = useState(false);
  const { listing, booking } = thread;
  const other = {
    ...thread.other,
    name: thread.other.name || t("inbox.anonymous"),
  };
  const title = listing
    ? locale === "ar"
      ? listing.titleAr
      : listing.titleEn
    : "";
  const bookingHref = booking
    ? booking.iAmHost
      ? pathsConfig.host.booking(booking.id)
      : pathsConfig.trip(booking.id)
    : null;

  return (
    <header className="bg-card flex flex-col border-b">
      <div className="flex items-center gap-2 px-2 py-2 md:px-4">
        <TurboLink
          href={pathsConfig.messages}
          aria-label={t("thread.back")}
          className="hover:bg-secondary focus-visible:ring-ring grid size-11 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-2 md:hidden"
        >
          <Icons.ArrowLeft className="size-5 rtl:rotate-180" aria-hidden />
        </TurboLink>
        <Avatar className="size-10 shrink-0">
          <AvatarImage src={other.image ?? undefined} alt="" />
          <AvatarFallback className="bg-accent text-accent-foreground font-heading font-medium">
            {Array.from(other.name.trim())[0]?.toUpperCase() ?? (
              <Icons.UserRound className="size-5" />
            )}
          </AvatarFallback>
        </Avatar>
        <h2
          dir="auto"
          className="type-title text-foreground min-w-0 flex-1 truncate"
        >
          {other.name}
        </h2>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={t("menu.open")}
            className="hover:bg-secondary focus-visible:ring-ring grid size-11 shrink-0 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-2"
          >
            <Icons.EllipsisVertical className="size-5" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuGroup>
              {blockedByMe ? (
                <DropdownMenuItem onClick={onUnblock}>
                  <Icons.Check className="size-4" aria-hidden />
                  {t("menu.unblock", { name: other.name })}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => setBlocking(true)}
                >
                  <Icons.Ban className="size-4" aria-hidden />
                  {t("menu.block", { name: other.name })}
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {listing && (
        <div className="bg-muted/50 flex items-center gap-3 border-t px-4 py-2.5">
          <TurboLink
            href={pathsConfig.experiences.experience(listing.slug)}
            className="focus-visible:ring-ring relative block size-12 shrink-0 overflow-hidden rounded-lg outline-none focus-visible:ring-2"
            aria-label={`${t("context.viewListing")}: ${title}`}
          >
            {listing.image ? (
              <Image
                src={getExperienceImageUrl(listing.image)}
                alt=""
                fill
                sizes="48px"
                className="object-cover"
              />
            ) : (
              <ImagePlaceholder
                seed={listing.slug}
                label={ui.image.placeholder}
                className="size-full"
              />
            )}
          </TurboLink>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <TurboLink
              href={pathsConfig.experiences.experience(listing.slug)}
              dir="auto"
              className="type-small text-foreground truncate font-medium hover:underline"
            >
              {title}
            </TurboLink>
            {booking && bookingHref && (
              <p className="type-caption text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1">
                <StatusBadge ui={ui} kind="booking" status={booking.status} />
                <span className="type-numeric">
                  {formatDate(booking.startsAt, {
                    locale,
                    timeZone: booking.timezone || DEFAULT_TIMEZONE,
                  })}
                  {" · "}
                  {formatTime(booking.startsAt, {
                    locale,
                    timeZone: booking.timezone || DEFAULT_TIMEZONE,
                  })}
                </span>
                <TurboLink
                  href={bookingHref}
                  className={cn("text-primary font-medium hover:underline")}
                >
                  {t("context.viewBooking")}
                </TurboLink>
              </p>
            )}
          </div>
        </div>
      )}

      <BlockDialog
        open={blocking}
        onClose={() => setBlocking(false)}
        userId={other.id}
        name={other.name}
        onChanged={onBlocked}
      />
    </header>
  );
};
