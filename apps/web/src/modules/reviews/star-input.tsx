"use client";

import { formatNumber, useTranslation } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

interface StarInputProps {
  readonly name: string;
  /** 0 = nothing chosen yet. */
  readonly value: number;
  readonly onChange: (value: number) => void;
}

const STARS = [1, 2, 3, 4, 5] as const;

/** Five native radios drawn as stars: arrow keys, focus ring and screen readers all work. */
export const StarInput = ({ name, value, onChange }: StarInputProps) => {
  const { t, i18n } = useTranslation("reviews");

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="type-small text-foreground font-medium">
        {t("form.rating")}
      </legend>
      <div className="flex gap-1">
        {STARS.map((star) => (
          <label
            key={star}
            className="has-focus-visible:ring-ring grid size-11 cursor-pointer place-items-center rounded-lg has-focus-visible:ring-2"
          >
            <input
              type="radio"
              name={name}
              value={star}
              checked={value === star}
              onChange={() => onChange(star)}
              className="sr-only"
              aria-label={t("form.ratingOption", {
                count: formatNumber(star, { locale: i18n.language }),
              })}
            />
            <Icons.Star
              aria-hidden
              className={cn(
                "size-8 transition-colors duration-150",
                star <= value
                  ? "text-foreground fill-current"
                  : "text-muted-foreground",
              )}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
};
