import {
  BookingStatus,
  ExperienceStatus,
  PayoutStatus,
} from "@workspace/shared/constants";

import type { TFunction } from "@workspace/i18n";

/**
 * The words the shared primitives need, resolved once per page.
 * Plain data, so a server component can pass it down to client components.
 *
 * Server: `const ui = await getUi()` from `~/modules/common/components/ui.server`.
 * Client: `const ui = useUi()` from `~/modules/common/components/use-ui`.
 */
export interface UiLabels {
  readonly locale: string;
  readonly price: { readonly from: string; readonly perPerson: string };
  readonly rating: {
    readonly new: string;
    /** Contains `{{rating}}`. */
    readonly value: string;
    /** Contains `{{count}}`. */
    readonly reviews: string;
  };
  readonly image: { readonly placeholder: string };
  readonly loading: string;
  readonly status: {
    readonly booking: Record<BookingStatus, string>;
    readonly listing: Record<ExperienceStatus, string>;
    readonly payout: Record<PayoutStatus, string>;
  };
}

const mapStatuses = <T extends string>(
  values: readonly T[],
  label: (value: T) => string,
) => Object.fromEntries(values.map((v) => [v, label(v)])) as Record<T, string>;

export const buildUiLabels = (
  t: TFunction<"shell">,
  locale: string,
): UiLabels => ({
  locale,
  price: {
    from: t("ui.price.from"),
    perPerson: t("ui.price.perPerson"),
  },
  rating: {
    new: t("ui.rating.new"),
    value: t("ui.rating.value", { rating: "{{rating}}" }),
    reviews: t("ui.rating.reviews", { count: "{{count}}" }),
  },
  image: { placeholder: t("ui.image.placeholder") },
  loading: t("ui.loading"),
  status: {
    booking: mapStatuses(Object.values(BookingStatus), (s) =>
      t(`ui.status.booking.${s}`),
    ),
    listing: mapStatuses(Object.values(ExperienceStatus), (s) =>
      t(`ui.status.listing.${s}`),
    ),
    payout: mapStatuses(Object.values(PayoutStatus), (s) =>
      t(`ui.status.payout.${s}`),
    ),
  },
});
