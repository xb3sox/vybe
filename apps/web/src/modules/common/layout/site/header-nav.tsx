"use client";

import { useParams, usePathname } from "next/navigation";

import { getPathname } from "@workspace/i18n";
import { cn } from "@workspace/ui";

import { appConfig } from "~/config/app";
import { TurboLink } from "~/modules/common/turbo-link";

interface HeaderNavProps {
  readonly links: readonly { readonly href: string; readonly label: string }[];
  readonly label: string;
}

/** Desktop section links with the current section marked. */
export const HeaderNav = ({ links, label }: HeaderNavProps) => {
  const pathname = usePathname();
  const params = useParams();
  const locale = params.locale?.toString() ?? appConfig.locale;
  const path = pathname.replace(`/${locale}`, "") || "/";

  return (
    <nav aria-label={label} className="hidden md:block">
      <ul className="flex items-center gap-1">
        {links.map((link) => {
          const active = path.startsWith(link.href);

          return (
            <li key={link.href}>
              <TurboLink
                href={getPathname({
                  locale,
                  path: link.href,
                  defaultLocale: appConfig.locale,
                })}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "type-small text-muted-foreground hover:text-foreground hover:bg-secondary inline-flex h-10 items-center rounded-full px-4 font-medium transition-colors duration-200",
                  { "text-foreground bg-secondary": active },
                )}
              >
                {link.label}
              </TurboLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};
