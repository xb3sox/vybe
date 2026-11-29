import { formatNumber } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { TurboLink } from "~/modules/common/turbo-link";

import { StepGlyph } from "./step-glyph";

import type { GlyphName } from "./step-glyph";

const TONES = ["tone-sand", "tone-henna", "tone-clay", "tone-dusk"] as const;

interface StaticHeroProps {
  readonly title: string;
  readonly lead: string;
  readonly glyphs?: readonly GlyphName[];
  readonly children?: React.ReactNode;
}

/** Opening of a static page: the one `h1`, a lead, and a quiet brand panel on wide screens. */
export const StaticHero = ({
  title,
  lead,
  glyphs,
  children,
}: StaticHeroProps) => (
  <header className="border-border/70 border-b">
    <div className="mx-auto grid w-full max-w-[1280px] items-center gap-x-16 gap-y-8 px-4 py-10 sm:px-6 md:py-16 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:px-8">
      <div className="flex min-w-0 flex-col gap-5">
        <h1 className="type-display text-foreground">{title}</h1>
        <p className="type-lead text-muted-foreground measure text-pretty">
          {lead}
        </p>
        {children}
      </div>
      {glyphs && (
        <div aria-hidden className="hidden grid-cols-2 gap-4 lg:grid">
          {glyphs.slice(0, 4).map((name, index) => (
            <div
              key={name}
              className={cn(
                "text-accent-foreground relative isolate grid aspect-4/3 place-items-center overflow-hidden rounded-xl",
                TONES[index % TONES.length],
                index % 2 === 1 && "translate-y-6",
              )}
            >
              <div className="pattern-majlis absolute inset-0 -z-10" />
              <StepGlyph name={name} className="size-20" />
            </div>
          ))}
        </div>
      )}
    </div>
  </header>
);

export interface JourneyStep {
  readonly glyph: GlyphName;
  readonly title: string;
  readonly body: string;
}

interface JourneyProps {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly steps: readonly JourneyStep[];
  readonly locale: string;
  readonly action?: React.ReactNode;
}

/** A numbered path. The order is the content, so it is a real ordered list. */
export const Journey = ({
  id,
  title,
  description,
  steps,
  locale,
  action,
}: JourneyProps) => (
  <section
    id={id}
    aria-labelledby={`${id}-title`}
    className="flex scroll-mt-24 flex-col gap-8"
  >
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="flex flex-col gap-1.5">
        <h2 id={`${id}-title`} className="type-h2 text-foreground">
          {title}
        </h2>
        <p className="type-body text-muted-foreground measure text-pretty">
          {description}
        </p>
      </div>
      {action}
    </div>
    <ol className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
      {steps.map((step, index) => (
        <li
          key={step.glyph}
          className="flex gap-4 sm:flex-col sm:gap-5 lg:gap-6"
        >
          <div
            className={cn(
              "text-accent-foreground relative isolate grid size-20 shrink-0 place-items-center overflow-hidden rounded-xl sm:aspect-5/3 sm:size-auto sm:w-full",
              TONES[index % TONES.length],
            )}
          >
            <div className="pattern-majlis absolute inset-0 -z-10" />
            <StepGlyph name={step.glyph} className="size-12 sm:size-20" />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <h3 className="type-h3 text-foreground flex items-baseline gap-2.5">
              <span className="type-numeric text-primary">
                {formatNumber(index + 1, { locale })}
              </span>
              {step.title}
            </h3>
            <p className="type-body text-muted-foreground text-pretty">
              {step.body}
            </p>
          </div>
        </li>
      ))}
    </ol>
  </section>
);

interface CtaBandProps {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly primary: { readonly href: string; readonly label: string };
  readonly secondary?: { readonly href: string; readonly label: string };
}

/** The page's one call to action, on the tinted surface. */
export const CtaBand = ({
  id,
  title,
  body,
  primary,
  secondary,
}: CtaBandProps) => (
  <section
    aria-labelledby={id}
    className="bg-accent text-accent-foreground relative isolate overflow-hidden rounded-xl"
  >
    <div aria-hidden className="pattern-majlis absolute inset-0 -z-10" />
    <div className="flex flex-col items-start gap-6 p-6 sm:p-10 lg:flex-row lg:items-center lg:justify-between lg:p-14">
      <div className="flex flex-col gap-2">
        <h2 id={id} className="type-h2 max-w-[24ch]">
          {title}
        </h2>
        <p className="type-lead measure text-pretty">{body}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <TurboLink
          href={primary.href}
          className={buttonVariants({
            size: "lg",
            className: "h-12 rounded-lg px-7",
          })}
        >
          {primary.label}
          <Icons.ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
        </TurboLink>
        {secondary && (
          <TurboLink
            href={secondary.href}
            className="type-body text-accent-foreground inline-flex min-h-11 items-center rounded-lg px-2 font-medium underline underline-offset-4 hover:no-underline"
          >
            {secondary.label}
          </TurboLink>
        )}
      </div>
    </div>
  </section>
);
