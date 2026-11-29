"use client";

import { usePathname, useRouter } from "next/navigation";

import { getPathname, Locale, useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { appConfig } from "~/config/app";
import { setLocaleCookie } from "~/modules/common/i18n/actions";

/** One-tap toggle between Arabic and English (keeps the current path, query and hash). */
export const LanguageSwitcher = () => {
  const router = useRouter();
  const path = usePathname();
  const { t, i18n } = useTranslation("shell");

  const next = i18n.language === Locale.AR ? Locale.EN : Locale.AR;

  const onSwitch = async () => {
    await setLocaleCookie(next);
    /* Keep filters, pagination and anchors across the switch. */
    const { search, hash } = window.location;
    router.push(
      `${getPathname({ locale: next, path, defaultLocale: appConfig.locale })}${search}${hash}`,
    );
    router.refresh();
  };

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={onSwitch}
      aria-label={t("language.switch")}
      lang={next}
    >
      <Icons.Languages className="size-4" />
      {t(`language.${next}`)}
    </Button>
  );
};
