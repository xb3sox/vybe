import { formatDate, formatMoney, formatNumber } from "@workspace/i18n";
import { HALALAS_PER_UNIT } from "@workspace/shared/constants";
import { Icons } from "@workspace/ui-web/icons";

import { TurboLink } from "~/modules/common/turbo-link";

import type { SearchFilters } from "../lib/search-params";
import type { FacetsDto } from "@workspace/api/lib/experiences";
import type { TFunction } from "@workspace/i18n";

interface ActiveFiltersProps {
  readonly t: TFunction<"experiences">;
  readonly locale: string;
  readonly filters: SearchFilters;
  readonly facets: FacetsDto;
  readonly hrefFor: (filters: Partial<SearchFilters>) => string;
}

interface Chip {
  key: string;
  label: string;
  href: string;
}

/** A calendar day is shown as written: no time-zone shift. */
const formatDay = (day: string, locale: string) =>
  formatDate(`${day}T12:00:00Z`, {
    locale,
    timeZone: "UTC",
    dateStyle: undefined,
    weekday: "short",
    day: "numeric",
    month: "short",
  });

export const getCityName = (facets: FacetsDto, city: string) =>
  facets.cities.find((item) => item.city === city)?.label ?? city;

/** One removable chip per active filter. Each chip is a link to the search without it. */
export const ActiveFilters = ({
  t,
  locale,
  filters,
  facets,
  hrefFor,
}: ActiveFiltersProps) => {
  const without = (patch: Partial<SearchFilters>) =>
    hrefFor({ ...filters, ...patch, page: 1 });
  const money = (sar: number) =>
    formatMoney(sar * HALALAS_PER_UNIT, { locale });

  const chips = [
    filters.q && {
      key: "q",
      label: `“${filters.q}”`,
      href: without({ q: undefined }),
    },
    filters.city && {
      key: "city",
      label: getCityName(facets, filters.city),
      href: without({ city: undefined }),
    },
    filters.category && {
      key: "category",
      label: t(`categories.${filters.category}`),
      href: without({ category: undefined }),
    },
    filters.date && {
      key: "date",
      label:
        filters.to && filters.to !== filters.date
          ? `${formatDay(filters.date, locale)} – ${formatDay(filters.to, locale)}`
          : formatDay(filters.date, locale),
      href: without({ date: undefined, to: undefined }),
    },
    filters.guests && {
      key: "guests",
      label: t("filters.guestsValue", {
        count: formatNumber(filters.guests, { locale }),
      }),
      href: without({ guests: undefined }),
    },
    filters.min !== undefined && {
      key: "min",
      label: t("filters.priceFrom", { price: money(filters.min) }),
      href: without({ min: undefined }),
    },
    filters.max !== undefined && {
      key: "max",
      label: t("filters.priceUpTo", { price: money(filters.max) }),
      href: without({ max: undefined }),
    },
    ...filters.audience.map((audience) => ({
      key: audience,
      label: t(`audience.${audience}`),
      href: without({
        audience: filters.audience.filter((item) => item !== audience),
      }),
    })),
  ].filter((chip): chip is Chip => typeof chip === "object");

  if (chips.length === 0) return null;

  return (
    <ul aria-label={t("filters.active")} className="flex flex-wrap gap-2">
      {chips.map((chip) => (
        <li key={chip.key}>
          <TurboLink
            href={chip.href}
            aria-label={t("filters.remove", { label: chip.label })}
            className="bg-secondary text-secondary-foreground hover:bg-accent hover:text-accent-foreground type-small flex h-9 items-center gap-1.5 rounded-full ps-3.5 pe-2.5 font-medium transition-colors duration-150"
          >
            <bdi>{chip.label}</bdi>
            <Icons.X aria-hidden className="size-3.5" />
          </TurboLink>
        </li>
      ))}
      {chips.length > 1 && (
        <li>
          <TurboLink
            href={hrefFor({})}
            className="text-primary type-small flex h-9 items-center px-2 font-medium underline-offset-4 hover:underline"
          >
            {t("filters.clear")}
          </TurboLink>
        </li>
      )}
    </ul>
  );
};
