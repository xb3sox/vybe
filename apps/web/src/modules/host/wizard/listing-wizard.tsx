"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  getListingIssues,
  STEP_FIELDS,
  WIZARD_STEPS,
  listingFieldsSchema,
} from "@workspace/api/lib/host";
import { formatNumber, useTranslation } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";
import { Spinner } from "@workspace/ui-web/spinner";
import { toast } from "@workspace/ui-web/toast";

import { trackEvent } from "~/lib/analytics/events";

import { hostMutations } from "../lib/api";
import { PhotosStep } from "./step-photos";
import { ReviewStep } from "./step-review";
import { BasicsStep, DetailsStep, PricingStep } from "./steps";
import { useListingDraft } from "./use-listing-draft";

import type { ListingData } from "../lib/server";
import type { StepProps } from "./parts";
import type { ListingField, WizardStep } from "@workspace/api/lib/host";

const REVIEW = "review";
type Step = WizardStep | typeof REVIEW;
const STEPS: Step[] = [...WIZARD_STEPS, REVIEW];

interface ListingWizardProps {
  readonly listing: ListingData | null;
  readonly locale: string;
  /** Localised paths the wizard navigates to. */
  readonly listingsHref: string;
  readonly editHref: (id: string) => string;
}

/** Issues are judged on what would be saved: empty list rows do not count. */
const issuesOf = (fields: ListingData["fields"]): ListingField[] =>
  getListingIssues({
    ...fields,
    includedAr: fields.includedAr.map((l) => l.trim()).filter(Boolean),
    includedEn: fields.includedEn.map((l) => l.trim()).filter(Boolean),
  });

/**
 * Four short steps and a review, one thumb-reachable bar at the bottom.
 * Drafts save themselves; a listing already in review or live is saved once,
 * at the end, and goes back to review.
 */
export const ListingWizard = (props: ListingWizardProps) => {
  const { t } = useTranslation("host");
  const router = useRouter();
  const draft = useListingDraft(props.listing);
  const [step, setStep] = useState<Step>(STEPS[0] ?? REVIEW);
  const [attempted, setAttempted] = useState<Step[]>([]);
  const [isLeaving, setIsLeaving] = useState(false);

  const issues = issuesOf(draft.fields);
  const stepIssues =
    step === REVIEW
      ? issues
      : issues.filter((field) => STEP_FIELDS[step].includes(field));
  const index = STEPS.indexOf(step);
  const isLast = step === REVIEW;
  const isValidShape = listingFieldsSchema.safeParse(draft.fields).success;

  const submit = useMutation(hostMutations.submitListing);
  const isBusy = submit.isPending || isLeaving;

  const goTo = (next: Step) => {
    setStep(next);
    window.scrollTo({ top: 0 });
    /* Entering the wizard URL of a new draft keeps a reload on the same listing. */
    void (async () => {
      await draft.flush();
      const { id } = draft.getMeta();
      if (!props.listing && id) {
        window.history.replaceState(null, "", props.editHref(id));
      }
    })();
  };

  const handleNext = () => {
    setAttempted((current) => [...new Set([...current, step])]);
    if (stepIssues.length > 0) return;
    goTo(STEPS[index + 1] ?? REVIEW);
  };

  const handleFinish = async () => {
    setAttempted(STEPS);
    if (issues.length > 0 || !isValidShape) return;

    const isSaved = await draft.flush();
    const { id, version } = draft.getMeta();
    if (!isSaved || !id) {
      toast.add({ type: "error", title: t("wizard.saveFailed") });
      return;
    }

    try {
      /* Drafts are submitted; anything else re-entered review when it was saved. */
      if (draft.isAutosave) await submit.mutateAsync({ id, version });
      void trackEvent("host_listing_submitted", {
        isResubmission: !draft.isAutosave,
      });
      setIsLeaving(true);
      toast.add({
        type: "success",
        title: draft.isAutosave ? t("wizard.submitted") : t("wizard.saved"),
      });
      router.push(props.listingsHref);
      router.refresh();
    } catch {
      /* Toasted globally. */
    }
  };

  const stepProps: StepProps = {
    fields: draft.fields,
    update: draft.update,
    issues: stepIssues,
    showErrors: attempted.includes(step),
    locale: props.locale,
    t,
  };
  const saveLabel = {
    idle: draft.isAutosave ? t("wizard.save.idle") : t("wizard.save.manual"),
    saving: t("wizard.save.saving"),
    saved: t("wizard.save.saved"),
    error: t("wizard.save.error"),
  }[draft.saveState];

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-6 sm:px-6 md:pt-10">
      <header className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <h1 className="type-h2 text-foreground">
            {props.listing ? t("wizard.editTitle") : t("newListing.title")}
          </h1>
          <p
            role="status"
            className={cn(
              "type-caption mt-2 shrink-0",
              draft.saveState === "error"
                ? "text-destructive"
                : "text-muted-foreground",
            )}
          >
            {saveLabel}
          </p>
        </div>
        <p className="type-small text-muted-foreground">
          {t("wizard.progress", {
            step: formatNumber(index + 1, { locale: props.locale }),
            total: formatNumber(STEPS.length, { locale: props.locale }),
            name: t(`wizard.steps.${step}`),
          })}
        </p>
        <ol className="flex gap-1.5" aria-label={t("wizard.stepsLabel")}>
          {STEPS.map((item, at) => (
            <li key={item} className="flex-1">
              <button
                type="button"
                aria-current={item === step ? "step" : undefined}
                aria-label={t(`wizard.steps.${item}`)}
                className="focus-visible:ring-ring/50 block w-full rounded-full py-2 outline-none focus-visible:ring-[3px]"
                onClick={() => goTo(item)}
              >
                <span
                  className={cn(
                    "block h-1.5 rounded-full transition-colors duration-200",
                    at <= index ? "bg-primary" : "bg-secondary",
                  )}
                />
              </button>
            </li>
          ))}
        </ol>
        {!draft.isAutosave && (
          <p className="type-small bg-accent/60 text-accent-foreground rounded-lg px-3 py-2">
            {t("wizard.reviewAgain")}
          </p>
        )}
      </header>

      <section aria-label={t(`wizard.steps.${step}`)} className="pb-4">
        {step === "basics" && <BasicsStep {...stepProps} />}
        {step === "details" && <DetailsStep {...stepProps} />}
        {step === "pricing" && <PricingStep {...stepProps} />}
        {step === "photos" && (
          <PhotosStep
            {...stepProps}
            savedKeys={props.listing?.fields.images ?? []}
          />
        )}
        {step === REVIEW && (
          <ReviewStep
            {...stepProps}
            rejectionNote={props.listing?.rejectionNote ?? null}
            onEdit={goTo}
          />
        )}
      </section>

      <div className="bg-background/95 sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 -mx-4 flex items-center gap-3 border-t px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 md:bottom-0">
        <Button
          type="button"
          variant="ghost"
          size="lg"
          className="min-h-12"
          disabled={index === 0 || isBusy}
          onClick={() => goTo(STEPS[index - 1] ?? "basics")}
        >
          <Icons.ChevronLeft aria-hidden className="rtl:rotate-180" />
          {t("wizard.back")}
        </Button>
        <Button
          type="button"
          size="lg"
          className="min-h-12 flex-1"
          disabled={isBusy}
          onClick={isLast ? () => void handleFinish() : handleNext}
        >
          {isBusy ? (
            <Spinner className="size-4" />
          ) : isLast ? (
            draft.isAutosave ? (
              t("wizard.submit")
            ) : (
              t("wizard.saveAndReview")
            )
          ) : (
            t("wizard.next")
          )}
        </Button>
      </div>
    </div>
  );
};
