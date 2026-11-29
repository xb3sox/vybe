import { UserRole } from "@workspace/auth";
import { buttonVariants } from "@workspace/ui-web/button";

import { pathsConfig } from "~/config/paths";
import { requireRole } from "~/lib/auth/guards";
import { getLocale, getTranslation } from "~/lib/i18n";
import { NamespaceBundles } from "~/modules/common/namespace-bundles";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

/** Host tools: hosts and admins only. Everyone else is sent to "Become a host". */
export default async function HostLayout(props: { children: React.ReactNode }) {
  await requireRole([UserRole.HOST, UserRole.ADMIN], {
    fallback: pathsConfig.marketing.becomeAHost,
  });
  const locale = await getLocale();
  const { t } = await getTranslation({ ns: "shell", locale });

  const links = [
    { href: pathsConfig.host.index, label: t("host.overview") },
    { href: pathsConfig.host.listings.index, label: t("host.listings") },
    { href: pathsConfig.host.calendar, label: t("host.calendar") },
    { href: pathsConfig.host.bookings, label: t("host.bookings") },
    { href: pathsConfig.host.reviews, label: t("host.reviews") },
    { href: pathsConfig.host.earnings, label: t("host.earnings") },
  ];

  return (
    <NamespaceBundles namespaces={["host"]}>
      <div className="flex w-full flex-col">
        <nav aria-label={t("host.nav")} className="border-b">
          <ul className="mx-auto flex w-full max-w-[1280px] [scrollbar-width:none] gap-1 overflow-x-auto px-2 py-1.5 sm:px-4 lg:px-6 [&::-webkit-scrollbar]:hidden">
            {links.map((link) => (
              <li key={link.href} className="shrink-0">
                <TurboLink
                  href={localePath(locale, link.href)}
                  className={buttonVariants({
                    variant: "ghost",
                    className: "min-h-11 px-3",
                  })}
                >
                  {link.label}
                </TurboLink>
              </li>
            ))}
          </ul>
        </nav>
        {props.children}
      </div>
    </NamespaceBundles>
  );
}
