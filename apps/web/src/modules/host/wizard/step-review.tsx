"use client";

import {
  getCityLabel,
  STEP_FIELDS,
  WIZARD_STEPS,
} from "@workspace/api/lib/host";
import { formatMoney, formatNumber } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { formatDuration } from "~/modules/experiences/lib/dates";

import { Panel } from "../lib/fields";

import type { StepProps } from "./parts";
import type { WizardStep } from "@workspace/api/lib/host";

interface ReviewStepProps extends Omit<StepProps, "update" | "showErrors"> {
  readonly onEdit: (step: WizardStep) => void;
  readonly rejectionNote: string | null;
}

/** Both languages, each on its own line (one mixed line scrambles the order). */
const both = (ar: string, en: string): React.ReactNode =>
  ar.trim() || en.trim() ? (
    <>
      {ar.trim() && (
        <bdi dir="rtl" lang="ar" className="block">
          {ar}
        </bdi>
      )}
      {en.trim() && (
        <bdi dir="ltr" lang="en" className="block">
          {en}
        </bdi>
      )}
    </>
  ) : (
    "—"
  );

/** Everything in one place before it goes to review, with what is still missing. */
export const ReviewStep = ({
  fields,
  issues,
  locale,
  t,
  onEdit,
  rejectionNote,
}: ReviewStepProps) => {
  const rows: Record<WizardStep, [string, React.ReactNode][]> = {
    basics: [
      [t("wizard.basics.title"), both(fields.titleAr, fields.titleEn)],
      [t("wizard.basics.category"), t(`wizard.categories.${fields.category}`)],
      [t("wizard.basics.city"), getCityLabel(fields.city, locale)],
    ],
    details: [
      [
        t("wizard.details.description"),
        t("wizard.review.characters", {
          ar: formatNumber(fields.descriptionAr.trim().length, { locale }),
          en: formatNumber(fields.descriptionEn.trim().length, { locale }),
        }),
      ],
      [
        t("wizard.details.meetingPoint"),
        both(fields.meetingPointAr, fields.meetingPointEn),
      ],
      [
        t("wizard.details.audience"),
        new Intl.ListFormat(locale).format(
          fields.audience.map((tag) => t(`wizard.audience.${tag}`)),
        ) || t("wizard.audience.EVERYONE"),
      ],
    ],
    pricing: [
      [
        t("wizard.pricing.price"),
        fields.priceHalalas === 0
          ? t("wizard.review.free")
          : formatMoney(fields.priceHalalas, { locale }),
      ],
      [
        t("wizard.pricing.duration"),
        formatDuration(fields.durationMinutes, locale),
      ],
      [
        t("wizard.review.group"),
        `${formatNumber(fields.minGuests, { locale })} – ${formatNumber(fields.maxGuests, { locale })}`,
      ],
    ],
    photos: [
      [
        t("wizard.photos.title"),
        formatNumber(fields.images.length, { locale }),
      ],
    ],
  };

  return (
    <div className="flex flex-col gap-4">
      {rejectionNote && (
        <Panel className="border-destructive/40 gap-1">
          <h3 className="type-title text-foreground">
            {t("wizard.review.rejected")}
          </h3>
          <p className="type-body text-muted-foreground">{rejectionNote}</p>
        </Panel>
      )}
      {issues.length > 0 ? (
        <Panel className="gap-2" role="status">
          <h3 className="type-title text-foreground">
            {t("wizard.review.missing")}
          </h3>
          <ul className="type-body text-muted-foreground list-disc ps-5">
            {issues.map((field) => (
              <li key={field}>{t(`wizard.errors.${field}`)}</li>
            ))}
          </ul>
        </Panel>
      ) : (
        <Panel className="flex-row items-center gap-3" role="status">
          <Icons.CircleCheck
            aria-hidden
            className="text-success size-5 shrink-0"
          />
          <p className="type-body text-foreground">
            {t("wizard.review.ready")}
          </p>
        </Panel>
      )}

      {WIZARD_STEPS.map((step) => {
        const isMissing = STEP_FIELDS[step].some((field) =>
          issues.includes(field),
        );

        return (
          <Panel key={step} className="gap-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="type-title text-foreground">
                {t(`wizard.steps.${step}`)}
              </h3>
              <Button
                type="button"
                variant={isMissing ? "outline" : "ghost"}
                className="min-h-11"
                onClick={() => onEdit(step)}
              >
                {isMissing
                  ? t("wizard.review.complete")
                  : t("wizard.review.edit")}
              </Button>
            </div>
            <dl className="flex flex-col gap-2">
              {rows[step].map(([label, value]) => (
                <div key={label} className="flex flex-col gap-0.5">
                  <dt className="type-caption text-muted-foreground">
                    {label}
                  </dt>
                  <dd className="type-body text-foreground break-words">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>
        );
      })}
    </div>
  );
};
