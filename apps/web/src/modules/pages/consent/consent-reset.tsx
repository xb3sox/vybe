"use client";

import { useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";

import { clearConsent } from "./consent";

/** On the cookie notice page: brings the consent notice back so the choice can be changed. */
export const ConsentReset = () => {
  const { t } = useTranslation("pages");

  return (
    <Button variant="outline" size="lg" onClick={clearConsent}>
      {t("consent.change")}
    </Button>
  );
};
