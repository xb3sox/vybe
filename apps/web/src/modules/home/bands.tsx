import { formatNumber } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { TurboLink } from "~/modules/common/turbo-link";
import { absoluteUrl, localePath } from "~/modules/experiences/lib/links";
import { StepGlyph } from "~/modules/pages/components/step-glyph";

import { SeeAll } from "./sections";

import type { TFunction } from "@workspace/i18n";

const linkClass =
  "type-body text-primary inline-flex min-h-11 w-fit items-center gap-1.5 font-medium underline-offset-4 hover:underline";

const STEPS = [
  { key: "discover", tone: "tone-sand" },
  { key: "book", tone: "tone-henna" },
  { key: "go", tone: "tone-clay" },
] as const;

/** The three-step version of "How it works", with the way to the full guide. */
export const StepsStrip = ({
  t,
  locale,
}: {
  readonly t: TFunction<"pages">;
  readonly locale: string;
}) => (
  <section aria-labelledby="home-steps" className="flex flex-col gap-8">
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
      <h2 id="home-steps" className="type-h2 text-foreground">
        {t("home.steps.title")}
      </h2>
      <SeeAll
        href={localePath(locale, pathsConfig.marketing.howItWorks)}
        label={t("home.steps.link")}
      />
    </div>
    <ol className="grid gap-x-8 gap-y-6 md:grid-cols-3">
      {STEPS.map(({ key, tone }, index) => (
        <li key={key} className="flex items-start gap-4">
          <div
            className={cn(
              "text-accent-foreground relative isolate grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl",
              tone,
            )}
          >
            <div
              aria-hidden
              className="pattern-majlis absolute inset-0 -z-10"
            />
            <StepGlyph name={key} className="size-10" />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <h3 className="type-title text-foreground flex items-baseline gap-2">
              <span className="type-numeric text-primary">
                {formatNumber(index + 1, { locale })}
              </span>
              {t(`home.steps.${key}.title`)}
            </h3>
            <p className="type-body text-muted-foreground text-pretty">
              {t(`home.steps.${key}.body`)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  </section>
);

const TRUST_ITEMS = ["reviews", "checked", "price", "groups"] as const;

/** Four claims the product keeps today, set as a plain list: no number we cannot back. */
export const TrustBand = ({
  t,
  locale,
  payments,
}: {
  readonly t: TFunction<"home">;
  readonly locale: string;
  readonly payments: string;
}) => (
  <section
    aria-labelledby="home-trust"
    className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
  >
    <div className="flex flex-col gap-2">
      <h2 id="home-trust" className="type-h2 text-foreground">
        {t("trust.title")}
      </h2>
      <p className="type-body text-muted-foreground text-pretty">{payments}</p>
      <TurboLink
        href={localePath(locale, pathsConfig.marketing.trust)}
        className={linkClass}
      >
        {t("trust.link")}
        <Icons.ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
      </TurboLink>
    </div>
    <ul className="grid gap-x-10 sm:grid-cols-2">
      {TRUST_ITEMS.map((key) => (
        <li
          key={key}
          className="border-border flex flex-col gap-1 border-t py-5"
        >
          <h3 className="type-title text-foreground">
            {t(`trust.${key}.title`)}
          </h3>
          <p className="type-body text-muted-foreground text-pretty">
            {t(`trust.${key}.body`)}
          </p>
        </li>
      ))}
    </ul>
  </section>
);

/** Share hook (issue 81): opens WhatsApp with a ready, localized message and the home link. */
export const InviteBand = ({
  t,
  locale,
}: {
  readonly t: TFunction<"pages">;
  readonly locale: string;
}) => {
  const link = absoluteUrl(localePath(locale, pathsConfig.index));
  const text = `${t("home.invite.message")} ${link}`;

  return (
    <section
      aria-labelledby="home-invite"
      className="bg-card flex flex-col items-start gap-5 rounded-xl border p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8"
    >
      <div className="flex flex-col gap-1">
        <h2 id="home-invite" className="type-h3 text-foreground">
          {t("home.invite.title")}
        </h2>
        <p className="type-body text-muted-foreground text-pretty">
          {t("home.invite.body")}
        </p>
      </div>
      <a
        href={`https://wa.me/?text=${encodeURIComponent(text)}`}
        target="_blank"
        rel="noopener noreferrer"
        className={buttonVariants({
          variant: "outline",
          size: "lg",
          className: "h-12 shrink-0 rounded-lg px-6",
        })}
      >
        <Icons.MessageCircle aria-hidden className="size-4" />
        {t("home.invite.cta")}
      </a>
    </section>
  );
};
