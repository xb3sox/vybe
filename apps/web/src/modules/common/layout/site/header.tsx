import { UserRole } from "@workspace/auth";
import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";

import { pathsConfig } from "~/config/paths";
import { getSession } from "~/lib/auth/server";
import { getLocale, getTranslation } from "~/lib/i18n";
import { Logo } from "~/modules/common/components/logo";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";
import { MessagesLink } from "~/modules/messages/unread-badge";
import { NotificationBell } from "~/modules/notifications/bell";

import { HeaderNav } from "./header-nav";
import { LanguageSwitcher } from "./language-switcher";
import { UserMenu } from "./user-menu";

/**
 * Three fixed zones that never shift between pages: logo, section links, account.
 * Primary mobile navigation lives in `BottomTabBar`; the section links hide under `md`.
 */
export const SiteHeader = async () => {
  const locale = await getLocale();
  const [{ t }, session] = await Promise.all([
    getTranslation({ ns: "shell", locale }),
    getSession(),
  ]);
  const user = session?.user;
  const isHost = user?.role === UserRole.HOST || user?.role === UserRole.ADMIN;

  const links = [
    { href: pathsConfig.experiences.index, label: t("nav.experiences") },
    { href: pathsConfig.communities.index, label: t("nav.communities") },
  ];

  return (
    <header className="bg-background/90 border-border/70 sticky inset-x-0 top-(--banner-height,0px) z-40 w-full border-b backdrop-blur-md">
      <div className="mx-auto grid h-16 w-full max-w-[1280px] grid-cols-[auto_1fr_auto] items-center gap-3 px-4 sm:px-6 md:h-[4.5rem] md:grid-cols-[1fr_auto_1fr] lg:px-8">
        <TurboLink
          href={localePath(locale, pathsConfig.index)}
          aria-label={t("brand.home")}
          className="flex w-fit items-center rounded-lg"
        >
          <Logo />
        </TurboLink>

        <HeaderNav links={links} label={t("nav.main")} />

        <div className="col-start-3 flex items-center justify-end gap-1 md:gap-2">
          <TurboLink
            href={localePath(
              locale,
              isHost
                ? pathsConfig.host.index
                : pathsConfig.marketing.becomeAHost,
            )}
            className={cn(
              buttonVariants({ variant: "ghost", size: "sm" }),
              "hidden rounded-full lg:inline-flex",
            )}
          >
            {isHost ? t("nav.hostDashboard") : t("nav.becomeAHost")}
          </TurboLink>
          {user && <NotificationBell />}
          <LanguageSwitcher />
          {user && <MessagesLink />}
          {user ? (
            <UserMenu user={user} />
          ) : (
            <TurboLink
              href={localePath(locale, pathsConfig.auth.login)}
              className={cn(
                buttonVariants({ size: "sm" }),
                "rounded-full px-4",
              )}
            >
              {t("nav.signIn")}
            </TurboLink>
          )}
        </div>
      </div>
    </header>
  );
};
