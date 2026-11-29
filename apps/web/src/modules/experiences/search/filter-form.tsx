import { MAX_SEARCH_GUESTS } from "@workspace/api/lib/experiences";
import { formatNumber } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";

import { pathsConfig } from "~/config/paths";
import { TurboLink } from "~/modules/common/turbo-link";

import { controlClass, FieldLabel, NativeSelect } from "../components/fields";
import { GetForm } from "../components/get-form";
import { toLocalDay } from "../lib/dates";
import { localePath } from "../lib/links";

import type { SearchFilters } from "../lib/search-params";
import type { FacetsDto } from "@workspace/api/lib/experiences";
import type { TFunction } from "@workspace/i18n";

interface FilterFormProps {
  readonly t: TFunction<"experiences">;
  readonly locale: string;
  readonly filters: SearchFilters;
  readonly facets: FacetsDto;
  /** Keeps ids unique: the form is rendered in the sidebar and in the sheet. */
  readonly idPrefix: string;
  /** Keep the buttons in view while the fields scroll (the phone sheet). */
  readonly hasStickyActions?: boolean;
  readonly className?: string;
}

const GUEST_OPTIONS = Array.from(
  { length: MAX_SEARCH_GUESTS },
  (_, index) => index + 1,
);

/**
 * Every filter as one GET form. Fields are uncontrolled and pre-filled from the
 * URL, so the form is server-rendered and the URL stays the single source of truth.
 */
export const FilterForm = ({
  t,
  locale,
  filters,
  facets,
  idPrefix,
  hasStickyActions,
  className,
}: FilterFormProps) => {
  const action = localePath(locale, pathsConfig.experiences.index);
  const id = (name: string) => `${idPrefix}-${name}`;
  const today = toLocalDay(new Date());
  /* A city or category from a shared link stays selectable even with no listings. */
  const cities = facets.cities.some((city) => city.city === filters.city)
    ? facets.cities
    : [
        ...facets.cities,
        ...(filters.city ? [{ city: filters.city, label: filters.city }] : []),
      ];

  return (
    <GetForm
      role="search"
      aria-label={t("filters.title")}
      action={action}
      /* A new URL means new defaults: remount so the fields follow the URL. */
      key={JSON.stringify(filters)}
      className={className}
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor={id("q")}>{t("filters.search")}</FieldLabel>
          <input
            id={id("q")}
            name="q"
            type="search"
            enterKeyHint="search"
            maxLength={120}
            defaultValue={filters.q ?? ""}
            placeholder={t("filters.searchPlaceholder")}
            className={controlClass}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor={id("city")}>{t("filters.city")}</FieldLabel>
          <NativeSelect
            id={id("city")}
            name="city"
            defaultValue={filters.city ?? ""}
          >
            <option value="">{t("filters.anyCity")}</option>
            {cities.map((city) => (
              <option key={city.city} value={city.city}>
                {city.label}
              </option>
            ))}
          </NativeSelect>
        </div>

        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor={id("category")}>
            {t("filters.category")}
          </FieldLabel>
          <NativeSelect
            id={id("category")}
            name="category"
            defaultValue={filters.category ?? ""}
          >
            <option value="">{t("filters.anyCategory")}</option>
            {facets.categories.map(({ category }) => (
              <option key={category} value={category}>
                {t(`categories.${category}`)}
              </option>
            ))}
          </NativeSelect>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <FieldLabel htmlFor={id("date")}>{t("filters.date")}</FieldLabel>
            <input
              id={id("date")}
              name="date"
              type="date"
              min={today}
              defaultValue={filters.date ?? ""}
              className={controlClass}
            />
          </div>
          {/* Kept in the form so a weekend (Fri to Sat) search survives a filter change. */}
          <div className="flex flex-col gap-1.5">
            <FieldLabel htmlFor={id("to")}>{t("filters.dateTo")}</FieldLabel>
            <input
              id={id("to")}
              name="to"
              type="date"
              min={today}
              defaultValue={filters.to ?? ""}
              className={controlClass}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor={id("guests")}>{t("filters.guests")}</FieldLabel>
          <NativeSelect
            id={id("guests")}
            name="guests"
            defaultValue={filters.guests ?? ""}
          >
            <option value="">{t("filters.anyGuests")}</option>
            {GUEST_OPTIONS.map((count) => (
              <option key={count} value={count}>
                {formatNumber(count, { locale })}
              </option>
            ))}
          </NativeSelect>
        </div>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="type-small text-foreground mb-1.5 font-medium">
            {t("filters.price")}
          </legend>
          <div className="grid grid-cols-2 gap-3">
            <input
              name="min"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              defaultValue={filters.min ?? ""}
              aria-label={t("filters.priceMin")}
              placeholder={t("filters.min")}
              className={controlClass}
            />
            <input
              name="max"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              defaultValue={filters.max ?? ""}
              aria-label={t("filters.priceMax")}
              placeholder={t("filters.max")}
              className={controlClass}
            />
          </div>
        </fieldset>

        {facets.audiences.length > 0 && (
          <fieldset className="flex flex-col">
            <legend className="type-small text-foreground mb-1 font-medium">
              {t("filters.audience")}
            </legend>
            {facets.audiences.map(({ audience }) => (
              <label
                key={audience}
                className="type-body text-foreground flex min-h-11 cursor-pointer items-center gap-3"
              >
                <input
                  type="checkbox"
                  name="audience"
                  value={audience}
                  defaultChecked={filters.audience.some(
                    (item) => item === audience,
                  )}
                  className="accent-primary size-5 shrink-0"
                />
                {t(`audience.${audience}` as "audience.EVERYONE")}
              </label>
            ))}
          </fieldset>
        )}

        {filters.sort && (
          <input type="hidden" name="sort" value={filters.sort} />
        )}
      </div>

      <div
        className={cn(
          "mt-6 flex items-center gap-3",
          hasStickyActions && "bg-background sticky bottom-0 py-3",
        )}
      >
        <button
          type="submit"
          className={buttonVariants({
            size: "lg",
            className: "h-11 flex-1 rounded-lg",
          })}
        >
          {t("filters.apply")}
        </button>
        <TurboLink
          href={action}
          className={buttonVariants({
            variant: "ghost",
            size: "lg",
            className: "h-11 rounded-lg",
          })}
        >
          {t("filters.clear")}
        </TurboLink>
      </div>
    </GetForm>
  );
};
