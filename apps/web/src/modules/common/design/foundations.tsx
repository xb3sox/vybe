import { Locale } from "@workspace/i18n";
import { cn } from "@workspace/ui";

import { Logo, LogoMark } from "~/modules/common/components/logo";

import type { TFunction } from "@workspace/i18n";

/** Token name, swatch classes, and the text class that must stay readable on it. */
const SWATCHES = [
  ["background", "bg-background", "text-foreground"],
  ["card", "bg-card", "text-card-foreground"],
  ["secondary", "bg-secondary", "text-secondary-foreground"],
  ["muted", "bg-muted", "text-muted-foreground"],
  ["accent", "bg-accent", "text-accent-foreground"],
  ["primary", "bg-primary", "text-primary-foreground"],
  ["success", "bg-success", "text-success-foreground"],
  ["warning", "bg-warning", "text-warning-foreground"],
  ["destructive", "bg-destructive", "text-destructive-foreground"],
  ["foreground", "bg-foreground", "text-background"],
] as const;

/** Type specimen, the same in both languages (not a translatable string). */
const SPECIMEN = "Aa أب";

const CHARTS = [
  "bg-chart-1",
  "bg-chart-2",
  "bg-chart-3",
  "bg-chart-4",
  "bg-chart-5",
] as const;

export const LogoDemo = () => (
  <div className="grid gap-4 sm:grid-cols-3">
    <div className="bg-card grid min-h-32 place-items-center rounded-xl border p-6">
      <Logo locale={Locale.AR} size="lg" label="فايب" />
    </div>
    <div className="bg-card grid min-h-32 place-items-center rounded-xl border p-6">
      <Logo locale={Locale.EN} size="lg" label="Vybe" />
    </div>
    <div className="grid min-h-32 place-items-center rounded-xl bg-[#A8401F] p-6">
      <LogoMark animated className="size-14 text-white" />
    </div>
  </div>
);

export const ColourDemo = () => (
  <div className="flex flex-col gap-4">
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {SWATCHES.map(([name, bg, text]) => (
        <li
          key={name}
          className={cn(
            "flex h-24 flex-col justify-between rounded-xl border p-3",
            bg,
            text,
          )}
        >
          <span className="type-caption font-medium" dir="ltr" lang="en">
            {name}
          </span>
          <span className="font-heading text-xl font-semibold" aria-hidden>
            {SPECIMEN}
          </span>
        </li>
      ))}
    </ul>
    <div className="flex h-3 overflow-hidden rounded-full" aria-hidden>
      {CHARTS.map((chart) => (
        <span key={chart} className={cn("flex-1", chart)} />
      ))}
    </div>
  </div>
);

const TYPE_STEPS = [
  ["type-display", "display"],
  ["type-h1", "heading"],
  ["type-h2", "heading"],
  ["type-h3", "heading"],
  ["type-title", "heading"],
  ["type-lead", "body"],
  ["type-body", "body"],
  ["type-small", "body"],
  ["type-caption", "caption"],
] as const;

export const TypeDemo = ({ t }: { t: TFunction<"shell"> }) => (
  <dl className="divide-border/70 flex flex-col divide-y">
    {TYPE_STEPS.map(([step, sample]) => (
      <div
        key={step}
        className="grid gap-x-6 gap-y-1 py-4 md:grid-cols-[9rem_1fr] md:items-baseline"
      >
        <dt
          className="type-caption text-muted-foreground font-mono"
          dir="ltr"
          lang="en"
        >
          {step}
        </dt>
        <dd className={cn(step, "text-foreground min-w-0")}>
          {t(`design.sample.${sample}`)}
        </dd>
      </div>
    ))}
  </dl>
);
