import { UserRole } from "@workspace/auth";
import { buttonVariants } from "@workspace/ui-web/button";

import { pathsConfig } from "~/config/paths";
import { requireRole } from "~/lib/auth/guards";
import { getTranslation } from "~/lib/i18n";
import { TurboLink } from "~/modules/common/turbo-link";

/** Host tools: hosts and admins only. Everyone else is sent to "Become a host". */
export default async function HostLayout(props: { children: React.ReactNode }) {
  await requireRole([UserRole.HOST, UserRole.ADMIN], {
    fallback: pathsConfig.marketing.becomeAHost,
  });
  const { t } = await getTranslation({ ns: "shell" });

  const links = [
    { href: pathsConfig.host.index, label: t("host.overview") },
    { href: pathsConfig.host.listings.index, label: t("host.listings") },
    { href: pathsConfig.host.calendar, label: t("host.calendar") },
    { href: pathsConfig.host.bookings, label: t("host.bookings") },
    { href: pathsConfig.host.earnings, label: t("host.earnings") },
  ];

  return (
    <div className="flex w-full flex-col">
      <nav aria-label={t("host.nav")} className="border-b">
        <ul className="flex gap-1 overflow-x-auto px-4 py-2 sm:container">
          {links.map((link) => (
            <li key={link.href} className="shrink-0">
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
      {props.children}
    </div>
  );
}
