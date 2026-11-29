import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { TurboLink } from "~/modules/common/turbo-link";

export const SiteFooter = async () => {
  const { t } = await getTranslation({ ns: "shell" });

  const links = [
    { href: pathsConfig.marketing.howItWorks, label: t("footer.howItWorks") },
    { href: pathsConfig.marketing.trust, label: t("footer.trust") },
    { href: pathsConfig.marketing.help, label: t("footer.help") },
    { href: pathsConfig.marketing.contact, label: t("footer.contact") },
    {
      href: pathsConfig.marketing.legal("terms-and-conditions"),
      label: t("footer.terms"),
    },
    {
      href: pathsConfig.marketing.legal("privacy-policy"),
      label: t("footer.privacy"),
    },
    {
      href: pathsConfig.marketing.legal("cookie-policy"),
      label: t("footer.cookies"),
    },
  ];

  return (
    <footer className="mt-auto border-t">
      <div className="text-muted-foreground flex flex-col gap-4 px-4 py-8 text-sm sm:container md:flex-row md:items-center md:justify-between">
        <nav aria-label={t("footer.nav")}>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {links.map((link) => (
              <li key={link.href}>
                <TurboLink href={link.href} className="hover:text-foreground">
                  {link.label}
                </TurboLink>
              </li>
            ))}
          </ul>
        </nav>
        <p>{t("footer.rights", { year: new Date().getFullYear() })}</p>
      </div>
    </footer>
  );
};
