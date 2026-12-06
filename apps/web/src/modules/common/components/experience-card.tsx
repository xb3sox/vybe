import { cn } from "@workspace/ui";

import { TurboLink } from "~/modules/common/turbo-link";

import { ImagePlaceholder } from "./image-placeholder";
import { PriceTag } from "./price-tag";
import { RatingStars } from "./rating-stars";

import type { UiLabels } from "./ui-labels";

interface ExperienceCardProps extends Omit<
  React.ComponentProps<"article">,
  "title"
> {
  readonly ui: UiLabels;
  readonly href: string;
  readonly title: string;
  readonly city: string;
  /** Lowest price for one guest, in integer halalas. */
  readonly priceHalalas: number;
  readonly currency?: string;
  readonly rating?: number | null;
  readonly reviewCount?: number;
  /** A ready `<Image fill />` (or similar). Leave empty to get the designed placeholder. */
  readonly image?: React.ReactNode;
  /** Stable id or slug: picks the placeholder tone. */
  readonly seed?: string;
  /** One short, useful label over the photo ("Family-friendly"). Not "Featured". */
  readonly badge?: React.ReactNode;
  /** Control over the photo corner (wishlist heart). Rendered outside the link. */
  readonly action?: React.ReactNode;
  /** A short trust line under the city ("Verified host"). */
  readonly trust?: React.ReactNode;
  readonly headingLevel?: "h2" | "h3" | "h4";
}

/**
 * The listing card. No box around it: the photo is the card, the text sits on the page.
 * The whole card is one link; `action` stays a separate control.
 */
export const ExperienceCard = ({
  ui,
  href,
  title,
  city,
  priceHalalas,
  currency,
  rating,
  reviewCount,
  image,
  seed,
  badge,
  action,
  trust,
  headingLevel: Heading = "h3",
  className,
  ...props
}: ExperienceCardProps) => (
  <article className={cn("group relative min-w-0", className)} {...props}>
    <TurboLink
      href={href}
      className="flex flex-col gap-3 rounded-xl outline-offset-4"
    >
      <div className="bg-secondary relative aspect-4/3 overflow-hidden rounded-xl">
        <div className="ease-out-soft absolute inset-0 transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100">
          {image ?? (
            <ImagePlaceholder
              seed={seed ?? href}
              label={ui.image.placeholder}
              className="size-full"
            />
          )}
        </div>
        {badge && (
          <span className="bg-card text-card-foreground type-caption absolute start-3 top-3 rounded-full px-2.5 py-1 font-medium shadow-sm">
            {badge}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex items-start justify-between gap-3">
          <Heading className="type-title text-foreground line-clamp-2 text-pretty">
            {title}
          </Heading>
          <RatingStars
            ui={ui}
            rating={rating}
            reviewCount={reviewCount}
            className="mt-0.5 shrink-0"
          />
        </div>
        <p className="type-small text-muted-foreground">{city}</p>
        {trust}
        <PriceTag ui={ui} halalas={priceHalalas} currency={currency} />
      </div>
    </TurboLink>
    {action && <div className="absolute end-3 top-3">{action}</div>}
  </article>
);

/** Responsive grid for listing cards: 1, 2, 3 then 4 columns. */
export const ExperienceGrid = ({
  className,
  ...props
}: React.ComponentProps<"div">) => (
  <div
    className={cn(
      "grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
      className,
    )}
    {...props}
  />
);
