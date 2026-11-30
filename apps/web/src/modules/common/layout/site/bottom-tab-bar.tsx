"use client";

import dynamic from "next/dynamic";
import { useParams, usePathname } from "next/navigation";

import { useTranslation } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import {
  Compass,
  Heart,
  MessageCircle,
  Ticket,
  UserRound,
} from "@workspace/ui-web/icon-set";

import { pathsConfig } from "~/config/paths";
import { TurboLink } from "~/modules/common/turbo-link";
import { useSignedInHint } from "~/modules/common/viewer";

/* Members only: the unread count needs the session and polls the API. */
const TabUnreadBadge = dynamic(() => import("./tab-unread-badge"));

const tabs = [
  { key: "explore", href: pathsConfig.index, icon: Compass },
  { key: "wishlist", href: pathsConfig.wishlist, icon: Heart },
  { key: "trips", href: pathsConfig.trips, icon: Ticket },
  { key: "messages", href: pathsConfig.messages, icon: MessageCircle },
  { key: "profile", href: pathsConfig.account.index, icon: UserRound },
] as const;

/**
 * Mobile-only primary navigation. The bar grows by the home-indicator inset, the tabs keep
 * their 56px height (the old app squeezed the tabs into the inset).
 */
export const BottomTabBar = () => {
  const { t } = useTranslation("shell");
  const pathname = usePathname();
  const params = useParams();
  const path = pathname.replace(`/${params.locale?.toString()}`, "") || "/";

  const showUnread = useSignedInHint() !== false;

  /* An open conversation owns the bottom edge (the composer); the way out is its back arrow. */
  if (/^\/messages\/[^/]+/.test(path)) return null;

  const isActive = (href: string) =>
    href === pathsConfig.index
      ? path === "/" || path.startsWith(pathsConfig.experiences.index)
      : path.startsWith(href);

  return (
    <nav
      aria-label={t("nav.main")}
      className="bg-background/95 border-border/70 fixed inset-x-0 bottom-0 z-40 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <ul className="mx-auto grid h-14 max-w-md grid-cols-5">
        {tabs.map(({ key, href, icon: Icon }) => {
          const active = isActive(href);

          return (
            <li key={key} className="min-w-0">
              <TurboLink
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "text-muted-foreground flex h-14 flex-col items-center justify-center gap-0.5 -outline-offset-4",
                  { "text-foreground": active },
                )}
              >
                <span
                  className={cn(
                    "relative grid h-7 w-12 place-items-center rounded-full transition-colors duration-200",
                    { "bg-accent text-accent-foreground": active },
                  )}
                >
                  <Icon
                    className="size-5"
                    strokeWidth={active ? 2.25 : 1.75}
                    aria-hidden
                  />
                  {key === "messages" && showUnread && (
                    <TabUnreadBadge part="dot" />
                  )}
                </span>
                <span
                  className={cn(
                    "max-w-full truncate px-1 text-[0.8125rem] leading-tight",
                    { "font-medium": active },
                  )}
                >
                  {t(`nav.${key}`)}
                </span>
                {key === "messages" && showUnread && (
                  <TabUnreadBadge part="label" />
                )}
              </TurboLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};
