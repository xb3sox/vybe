import { formatMoney } from "@workspace/i18n";
import { cn } from "@workspace/ui";

import type { UiLabels } from "./ui-labels";

interface PriceTagProps extends React.ComponentProps<"p"> {
  readonly ui: UiLabels;
  /** Integer halalas (1 SAR = 100). Never a float. */
  readonly halalas: number;
  readonly currency?: string;
  /** Show the leading "from" (listing cards). Turn off for an exact total. */
  readonly from?: boolean;
  /** Show the trailing "per person". */
  readonly perPerson?: boolean;
  readonly size?: "sm" | "md" | "lg";
}

const AMOUNT_SIZE = {
  sm: "text-base",
  md: "text-[1.0625rem]",
  lg: "text-2xl",
} as const;

/** "from SAR 320 per person" / "من 320 ر.س. للشخص". Always goes through `formatMoney`. */
export const PriceTag = ({
  ui,
  halalas,
  currency,
  from = true,
  perPerson = true,
  size = "md",
  className,
  ...props
}: PriceTagProps) => (
  <p
    className={cn(
      "type-small text-muted-foreground flex flex-wrap items-baseline gap-x-1",
      className,
    )}
    {...props}
  >
    {from && <span>{ui.price.from}</span>}
    <span
      className={cn(
        "type-numeric text-foreground font-semibold whitespace-nowrap",
        AMOUNT_SIZE[size],
      )}
    >
      {formatMoney(halalas, { locale: ui.locale, currency })}
    </span>
    {perPerson && <span>{ui.price.perPerson}</span>}
  </p>
);
