"use client";

import { useTranslation } from "@workspace/i18n";
import { Badge } from "@workspace/ui-web/badge";
import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";
import { Input } from "@workspace/ui-web/input";
import { Label } from "@workspace/ui-web/label";

/** Kit controls as they look under the Majlis theme. */
export const ControlsDemo = () => {
  const { t } = useTranslation("shell");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button>{t("design.sample.primary")}</Button>
        <Button variant="secondary">
          <Icons.MessageCircle aria-hidden />
          {t("design.sample.secondary")}
        </Button>
        <Button variant="outline">{t("design.sample.seeAll")}</Button>
        <Button variant="ghost">
          <Icons.Heart aria-hidden />
          {t("design.sample.ghost")}
        </Button>
        <Button disabled>{t("design.sample.primary")}</Button>
        <Badge variant="secondary">{t("design.sample.badge")}</Badge>
        <Badge variant="outline">{t("ui.rating.new")}</Badge>
      </div>
      <div className="flex max-w-sm flex-col gap-2">
        <Label htmlFor="design-email">{t("design.sample.email")}</Label>
        <Input
          id="design-email"
          type="email"
          dir="ltr"
          autoComplete="off"
          placeholder={t("design.sample.emailPlaceholder")}
          className="text-start"
        />
      </div>
    </div>
  );
};
