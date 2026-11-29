"use client";

import { useParams } from "next/navigation";

import { useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";

import { pathsConfig } from "~/config/paths";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

import { ConsentChoice, setConsent } from "./consent";
import { useConsentChoice } from "./use-consent";

/**
 * Small, non-blocking cookie notice. Nothing is rendered on the server or once a
 * choice exists, and it is fixed to the corner, so it never shifts the page.
 * Both answers are one tap; ignoring it leaves analytics off.
 */
export const ConsentNotice = () => {
  const { t } = useTranslation("pages");
  const params = useParams();
  const choice = useConsentChoice();

  if (choice !== null) return null;

  const locale = params.locale?.toString() ?? "";

  return (
    <section
      aria-label={t("consent.label")}
      className="bg-card text-card-foreground animate-in fade-in slide-in-from-bottom-2 fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-50 flex flex-col gap-4 rounded-xl border p-4 duration-300 motion-reduce:animate-none sm:inset-x-auto sm:start-4 sm:max-w-sm md:bottom-4"
    >
      <p className="type-small text-foreground text-pretty">
        {t("consent.body")}{" "}
        <TurboLink
          href={localePath(
            locale,
            pathsConfig.marketing.legal("cookie-policy"),
          )}
          className="text-primary font-medium underline underline-offset-4 hover:no-underline"
        >
          {t("consent.link")}
        </TurboLink>
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="outline"
          className="h-11"
          onClick={() => setConsent(ConsentChoice.ESSENTIAL)}
        >
          {t("consent.decline")}
        </Button>
        <Button
          className="h-11"
          onClick={() => setConsent(ConsentChoice.ANALYTICS)}
        >
          {t("consent.accept")}
        </Button>
      </div>
    </section>
  );
};
