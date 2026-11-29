import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { Logo } from "~/modules/common/components/logo";
import { TurboLink } from "~/modules/common/turbo-link";

import { LanguageSwitcher } from "./language-switcher";
import { ThemeModeToggle } from "./theme-mode-toggle";

export const SiteFooter = async () => {
  const { t } = await getTranslation({ ns: "shell" });

  const groups = [
    {
      title: t("footer.explore"),
      links: [
        { href: pathsConfig.experiences.index, label: t("nav.experiences") },
        { href: pathsConfig.communities.index, label: t("nav.communities") },
        {
          href: pathsConfig.marketing.becomeAHost,
          label: t("nav.becomeAHost"),
        },
      ],
    },
    {
      title: t("footer.support"),
      links: [
        {
          href: pathsConfig.marketing.howItWorks,
          label: t("footer.howItWorks"),
        },
        { href: pathsConfig.marketing.trust, label: t("footer.trust") },
        { href: pathsConfig.marketing.help, label: t("footer.help") },
        { href: pathsConfig.marketing.contact, label: t("footer.contact") },
      ],
    },
    {
      title: t("footer.legal"),
      links: [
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
      ],
    },
  ];

  return (
    <footer className="border-border/70 mt-auto border-t">
      <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-10 px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)]">
          <div className="flex flex-col items-start gap-4">
            <TurboLink
              href={pathsConfig.index}
              aria-label={t("brand.home")}
              className="rounded-lg"
            >
              <Logo />
            </TurboLink>
            <p className="font-heading text-foreground max-w-xs text-xl leading-snug font-medium">
              {t("brand.tagline")}
            </p>
          </div>

          <nav
            aria-label={t("footer.nav")}
            className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3"
          >
            {groups.map((group) => (
              <div key={group.title} className="flex flex-col gap-3">
                <h2 className="type-small text-foreground font-semibold">
                  {group.title}
                </h2>
                <ul className="flex flex-col gap-2.5">
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <TurboLink
                        href={link.href}
                        className="type-small text-muted-foreground hover:text-foreground transition-colors duration-200 hover:underline"
                      >
                        {link.label}
                      </TurboLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="border-border/70 flex flex-wrap items-center justify-between gap-4 border-t pt-6">
          <p className="type-small text-muted-foreground">
            {t("footer.rights", { year: new Date().getFullYear() })}
          </p>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <ThemeModeToggle />
          </div>
        </div>
      </div>
    </footer>
  );
};
