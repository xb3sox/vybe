import { pathsConfig } from "~/config/paths";
import { getLocale, getTranslation } from "~/lib/i18n";
import { Logo } from "~/modules/common/components/logo";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

import { LanguageSwitcher } from "./language-switcher";
import { ThemeModeToggle } from "./theme-mode-toggle";

export const SiteFooter = async () => {
  const locale = await getLocale();
  const { t } = await getTranslation({ ns: "shell", locale });
  const { marketing } = pathsConfig;

  const groups = [
    {
      title: t("footer.explore"),
      links: [
        { href: pathsConfig.experiences.index, label: t("nav.experiences") },
        { href: pathsConfig.communities.index, label: t("nav.communities") },
        { href: marketing.howItWorks, label: t("footer.howItWorks") },
      ],
    },
    {
      title: t("footer.hosting"),
      links: [
        { href: marketing.becomeAHost, label: t("nav.becomeAHost") },
        { href: `${marketing.howItWorks}#hosts`, label: t("footer.hostGuide") },
        { href: marketing.legal("host-terms"), label: t("footer.hostTerms") },
      ],
    },
    {
      title: t("footer.support"),
      links: [
        { href: marketing.help, label: t("footer.help") },
        { href: marketing.trust, label: t("footer.trust") },
        { href: marketing.contact, label: t("footer.contact") },
      ],
    },
    {
      title: t("footer.legal"),
      links: [
        {
          href: marketing.legal("terms-and-conditions"),
          label: t("footer.terms"),
        },
        { href: marketing.legal("privacy-policy"), label: t("footer.privacy") },
        { href: marketing.legal("refund-policy"), label: t("footer.refunds") },
        { href: marketing.legal("cookie-policy"), label: t("footer.cookies") },
      ],
    },
  ];

  return (
    <footer className="border-border/70 bg-secondary/40 mt-auto border-t">
      <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-12 px-4 pt-12 pb-8 sm:px-6 md:pt-16 lg:px-8">
        <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,2.4fr)]">
          <div className="flex flex-col items-start gap-4">
            <TurboLink
              href={localePath(locale, pathsConfig.index)}
              aria-label={t("brand.home")}
              className="rounded-lg"
            >
              <Logo />
            </TurboLink>
            <p className="font-heading text-foreground max-w-xs text-2xl leading-snug font-medium text-balance">
              {t("brand.tagline")}
            </p>
            <p className="type-small text-muted-foreground max-w-xs text-pretty">
              {t("brand.description")}
            </p>
          </div>

          <nav
            aria-label={t("footer.nav")}
            className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-4"
          >
            {groups.map((group) => (
              <div key={group.title} className="flex flex-col gap-3">
                <h2 className="type-small text-foreground font-semibold">
                  {group.title}
                </h2>
                <ul className="flex flex-col">
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <TurboLink
                        href={localePath(locale, link.href)}
                        className="type-small text-muted-foreground hover:text-foreground inline-flex min-h-9 items-center underline-offset-4 transition-colors duration-150 hover:underline"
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

        <div className="border-border/70 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 border-t pt-6">
          <div className="flex flex-col gap-1">
            <p className="type-small text-muted-foreground">
              {t("footer.payments")}
            </p>
            <p className="type-small text-muted-foreground">
              {t("footer.rights", { year: new Date().getFullYear() })}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <ThemeModeToggle />
          </div>
        </div>
      </div>
    </footer>
  );
};
