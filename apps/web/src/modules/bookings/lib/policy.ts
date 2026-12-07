import { formatDateTime } from "@workspace/i18n";
import { refundDeadlinesFor } from "@workspace/payments/pricing";

import type { CancellationPolicy } from "@workspace/shared/constants";

/**
 * The one-sentence refund rule for a booking's policy (`bookings:policy.*`),
 * with its deadlines in the listing's timezone.
 */
export const policySentence = ({
  policy,
  startsAt,
  locale,
  timeZone,
}: {
  policy: CancellationPolicy;
  startsAt: Date | string;
  locale: string;
  timeZone: string;
}) => {
  const { fullUntil, halfUntil } = refundDeadlinesFor(
    new Date(startsAt),
    policy,
  );
  const format = (date: Date) => formatDateTime(date, { locale, timeZone });

  return {
    key: `policy.${policy}` as const,
    values: {
      fullDate: fullUntil ? format(fullUntil) : "",
      halfDate: format(halfUntil),
    },
  };
};
