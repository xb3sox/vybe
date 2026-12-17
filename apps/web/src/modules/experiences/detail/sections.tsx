import { formatDate, formatNumber } from "@workspace/i18n";
import { CancellationPolicy } from "@workspace/shared/constants";
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui-web/avatar";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { TurboLink } from "~/modules/common/turbo-link";
import { MessageButton } from "~/modules/messages/message-button";

import { VerifiedHostBadge } from "../components/verified-host-badge";
import { formatDuration } from "../lib/dates";
import { localePath } from "../lib/links";

import type { ExperienceDetailDto } from "@workspace/api/lib/experiences";
import type { TFunction } from "@workspace/i18n";

interface SectionProps {
  readonly experience: ExperienceDetailDto;
  readonly t: TFunction<"experiences">;
  readonly locale: string;
}

const KNOWN_LANGUAGES = new Set(["ar", "en"]);

/** Duration, group size and languages, as a labelled list. */
export const Facts = ({ experience, t, locale }: SectionProps) => {
  const languages = experience.languages
    .filter((code) => KNOWN_LANGUAGES.has(code))
    .map((code) => t(`detail.languages.${code as "ar" | "en"}`));

  const facts = [
    {
      icon: Icons.Clock,
      label: t("detail.facts.duration"),
      value: formatDuration(experience.durationMinutes, locale),
    },
    {
      icon: Icons.UsersRound,
      label: t("detail.facts.groupSize"),
      value: t("detail.facts.groupSizeValue", {
        count: formatNumber(experience.maxGuests, { locale }),
      }),
    },
    languages.length > 0 && {
      icon: Icons.Languages,
      label: t("detail.facts.languages"),
      value: new Intl.ListFormat(locale, { type: "conjunction" }).format(
        languages,
      ),
    },
  ].filter((fact) => typeof fact === "object");

  return (
    <dl
      aria-label={t("detail.facts.label")}
      className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3"
    >
      {facts.map(({ icon: Icon, label, value }) => (
        /* A `dl` group holds only `dt` and `dd`: the icon sits inside the term, out of flow. */
        <div
          key={label}
          className="relative flex min-h-10 min-w-0 flex-col ps-[3.25rem]"
        >
          <dt className="type-caption text-muted-foreground">
            <span
              aria-hidden
              className="bg-secondary text-foreground absolute start-0 top-0 grid size-10 place-items-center rounded-full"
            >
              <Icon className="size-[1.125rem]" />
            </span>
            {label}
          </dt>
          <dd className="type-body type-numeric text-foreground font-medium">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
};

/** A titled list with check marks (highlights, what is included, what to bring). */
export const CheckList = ({
  id,
  title,
  items,
}: {
  readonly id: string;
  readonly title: string;
  readonly items: string[];
}) => {
  if (items.length === 0) return null;

  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="type-h3 text-foreground">
        {title}
      </h2>
      <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
        {items.map((item) => (
          <li key={item} className="type-body text-foreground flex gap-3">
            <Icons.Check
              aria-hidden
              className="text-primary mt-1 size-[1.125rem] shrink-0"
            />
            <span className="text-pretty">{item}</span>
          </li>
        ))}
      </ul>
    </section>
  );
};

/**
 * Where the experience happens, as far as the public may know: district and
 * city. The exact spot is sent with the booking, never published here.
 */
export const MeetingPoint = ({ experience, t, locale }: SectionProps) => {
  const place = [experience.district, experience.cityLabel]
    .filter(Boolean)
    .join(locale === "ar" ? "، " : ", ");

  return (
    <section aria-labelledby="meeting-point" className="flex flex-col gap-4">
      <h2 id="meeting-point" className="type-h3 text-foreground">
        {t("detail.meetingPoint.title")}
      </h2>
      <div className="flex gap-3">
        <Icons.MapPin
          aria-hidden
          className="text-primary mt-1 size-[1.125rem] shrink-0"
        />
        <div className="flex flex-col gap-1">
          <p className="type-body text-foreground font-medium">{place}</p>
          <p className="type-small text-muted-foreground text-pretty">
            {t("detail.meetingPoint.note")}
          </p>
        </div>
      </div>
    </section>
  );
};

export const HostCard = ({ experience, t, locale }: SectionProps) => {
  const { host } = experience;

  return (
    <section
      aria-labelledby="host"
      className="bg-card flex flex-col gap-5 rounded-xl border p-5 sm:p-6"
    >
      <h2 id="host" className="type-h3 text-foreground">
        {t("detail.host.title")}
      </h2>
      <div className="flex items-center gap-4">
        <Avatar className="size-14">
          {host.image && <AvatarImage src={host.image} alt="" />}
          <AvatarFallback className="type-title font-heading">
            {host.name.trim().charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="type-title text-foreground">
            <bdi>{host.name}</bdi>
          </p>
          <p className="type-small text-muted-foreground">
            {t("detail.host.since", {
              date: formatDate(host.memberSince, {
                locale,
                dateStyle: undefined,
                month: "long",
                year: "numeric",
              }),
            })}
          </p>
          <p className="type-small type-numeric text-muted-foreground">
            {t("detail.host.listings", {
              count: formatNumber(host.listingCount, { locale }),
            })}
          </p>
        </div>
      </div>
      {host.isVerified && <VerifiedHostBadge t={t} withHint />}
      {host.bio && (
        <p className="type-body text-foreground measure text-pretty">
          <bdi>{host.bio}</bdi>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <TurboLink
          href={localePath(locale, pathsConfig.profile(host.id))}
          className={buttonVariants({
            variant: "outline",
            className: "h-11 w-fit rounded-lg",
          })}
        >
          {t("detail.host.viewProfile")}
        </TurboLink>
        <MessageButton
          target={{ experienceId: experience.id }}
          returnTo={pathsConfig.experiences.experience(experience.slug)}
          className="w-fit rounded-lg"
        />
      </div>
    </section>
  );
};

/** Refund tiers per policy, earliest first (rules in `@workspace/payments/pricing`). */
const POLICY_TIERS = {
  [CancellationPolicy.FLEXIBLE]: [
    ["detail.policy.FLEXIBLE.early.when", "detail.policy.FLEXIBLE.early.what"],
    ["detail.policy.FLEXIBLE.late.when", "detail.policy.FLEXIBLE.late.what"],
  ],
  [CancellationPolicy.MODERATE]: [
    ["detail.policy.MODERATE.early.when", "detail.policy.MODERATE.early.what"],
    [
      "detail.policy.MODERATE.middle.when",
      "detail.policy.MODERATE.middle.what",
    ],
    ["detail.policy.MODERATE.late.when", "detail.policy.MODERATE.late.what"],
  ],
  [CancellationPolicy.STRICT]: [
    ["detail.policy.STRICT.early.when", "detail.policy.STRICT.early.what"],
    ["detail.policy.STRICT.late.when", "detail.policy.STRICT.late.what"],
  ],
} as const;

/** The listing's cancellation policy, tier by tier. */
export const Policy = ({ experience, t }: SectionProps) => {
  const policy = experience.cancellationPolicy;

  return (
    <section aria-labelledby="policy" className="flex flex-col gap-4">
      <h2 id="policy" className="type-h3 text-foreground">
        {t("detail.policy.title")}
      </h2>
      <p className="type-body text-foreground">
        <span className="font-medium">{t(`detail.policy.${policy}.name`)}</span>
        {" · "}
        {t(`detail.policy.${policy}.summary`)}
      </p>
      <dl className="divide-border divide-y rounded-xl border">
        {POLICY_TIERS[policy].map(([when, what]) => (
          <div
            key={when}
            className="flex flex-col gap-1 p-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
          >
            <dt className="type-body text-foreground font-medium">{t(when)}</dt>
            <dd className="type-body text-muted-foreground sm:text-end">
              {t(what)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
};
