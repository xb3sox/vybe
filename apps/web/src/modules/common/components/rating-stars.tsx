import { formatNumber } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

import type { UiLabels } from "./ui-labels";

/** Below this many reviews a number misleads, so we show "New" instead. */
export const MIN_REVIEWS_FOR_RATING = 3;

interface RatingStarsProps extends React.ComponentProps<"span"> {
  readonly ui: UiLabels;
  /** 0 to 5. */
  readonly rating?: number | null;
  readonly reviewCount?: number;
  /** `compact` = one star and the number (cards). `full` = five stars (detail pages, reviews). */
  readonly variant?: "compact" | "full";
  readonly showCount?: boolean;
}

const STARS = [0, 1, 2, 3, 4] as const;

const FiveStars = ({ rating }: { rating: number }) => (
  <span aria-hidden className="relative inline-flex">
    <span className="text-muted-foreground flex">
      {STARS.map((i) => (
        <Icons.Star key={i} className="size-4" />
      ))}
    </span>
    <span
      className="text-foreground absolute inset-y-0 start-0 flex overflow-hidden"
      style={{ width: `${(Math.min(5, Math.max(0, rating)) / 5) * 100}%` }}
    >
      {STARS.map((i) => (
        <Icons.Star key={i} className="size-4 shrink-0 fill-current" />
      ))}
    </span>
  </span>
);

export const RatingStars = ({
  ui,
  rating,
  reviewCount = 0,
  variant = "compact",
  showCount = true,
  className,
  ...props
}: RatingStarsProps) => {
  if (
    rating === null ||
    rating === undefined ||
    reviewCount < MIN_REVIEWS_FOR_RATING
  ) {
    return (
      <span
        className={cn("type-small text-foreground font-medium", className)}
        {...props}
      >
        {ui.rating.new}
      </span>
    );
  }

  const value = formatNumber(rating, {
    locale: ui.locale,
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const count = formatNumber(reviewCount, { locale: ui.locale });
  /* One review's own stars carry no count (the caller has none to give). */
  const score = ui.rating.value.replace("{{rating}}", value);
  const label = showCount
    ? `${score}. ${ui.rating.reviews.replace("{{count}}", count)}`
    : score;

  return (
    <span
      role="img"
      aria-label={label}
      className={cn(
        "type-small type-numeric text-foreground inline-flex items-center gap-1 font-medium whitespace-nowrap",
        className,
      )}
      {...props}
    >
      {variant === "full" ? (
        <FiveStars rating={rating} />
      ) : (
        <Icons.Star aria-hidden className="size-3.5 fill-current" />
      )}
      <span aria-hidden>{value}</span>
      {showCount && (
        <span aria-hidden className="text-muted-foreground font-normal">
          ({count})
        </span>
      )}
    </span>
  );
};
