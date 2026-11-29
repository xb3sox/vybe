import { UserRole } from "@workspace/auth";
import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { appConfig } from "~/config/app";
import { pathsConfig } from "~/config/paths";
import { getSession } from "~/lib/auth/server";
import { getTranslation } from "~/lib/i18n";
import { TurboLink } from "~/modules/common/turbo-link";

import { LanguageSwitcher } from "./language-switcher";
import { UserMenu } from "./user-menu";

/** Desktop + mobile top bar. Primary mobile navigation lives in `BottomTabBar`. */
export const SiteHeader = async () => {
  const [{ t }, session] = await Promise.all([
    getTranslation({ ns: "shell" }),
    getSession(),
  ]);
  const user = session?.user;
  const isHost = user?.role === UserRole.HOST || user?.role === UserRole.ADMIN;

  const links = [
    { href: pathsConfig.experiences.index, label: t("nav.experiences") },
    { href: pathsConfig.communities.index, label: t("nav.communities") },
  ];

  return (
    <header className="bg-background/80 sticky inset-x-0 top-(--banner-height,0px) z-40 w-full border-b backdrop-blur-sm">
      <div className="flex h-16 items-center justify-between gap-4 px-4 sm:container">
        <TurboLink
          href={pathsConfig.index}
          className="flex shrink-0 items-center gap-3"
          aria-label={t("nav.explore")}
        >
          <Icons.Logo className="text-primary h-8" />
          <span className="text-lg font-semibold" lang="en">
            {appConfig.name}
          </span>
        </TurboLink>

        <nav aria-label={t("nav.main")} className="hidden md:block">
          <ul className="flex items-center gap-1">
            {links.map((link) => (
              <li key={link.href}>
                <TurboLink
                  href={link.href}
                  className={buttonVariants({ variant: "ghost", size: "sm" })}
                >
                  {link.label}
                </TurboLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-1">
          <TurboLink
            href={
              isHost
                ? pathsConfig.host.index
                : pathsConfig.marketing.becomeAHost
            }
            className={cn(
              buttonVariants({ variant: "ghost", size: "sm" }),
              "hidden md:inline-flex",
            )}
          >
            {isHost ? t("nav.hostDashboard") : t("nav.becomeAHost")}
          </TurboLink>
          <LanguageSwitcher />
          {user ? (
            <UserMenu user={user} />
          ) : (
            <TurboLink
              href={pathsConfig.auth.login}
              className={buttonVariants({ size: "sm" })}
            >
              {t("nav.signIn")}
            </TurboLink>
          )}
        </div>
      </div>
    </header>
  );
};
