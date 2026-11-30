"use client";

import { useTranslation } from "@workspace/i18n";
import { buttonVariants } from "@workspace/ui-web/button";
import { Flag } from "@workspace/ui-web/icon-set";

/** Round icon-only button (next to share / save), or a quiet text button. */
export const reportTriggerClass = (iconOnly: boolean) =>
  iconOnly
    ? buttonVariants({
        variant: "outline",
        size: "icon-lg",
        className: "rounded-full",
      })
    : buttonVariants({
        variant: "ghost",
        size: "sm",
        className: "text-muted-foreground min-h-11 gap-1.5 px-2",
      });

/** The flag and the "Report" label (screen-reader only on the icon button). */
export const ReportTriggerContent = ({
  iconOnly,
}: {
  readonly iconOnly: boolean;
}) => {
  const { t } = useTranslation("profile");

  return (
    <>
      <Flag aria-hidden className="size-4" />
      {iconOnly ? <span className="sr-only">{t("report.action")}</span> : null}
      {iconOnly ? null : t("report.action")}
    </>
  );
};
