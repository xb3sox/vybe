import {
  BookingStatus,
  ExperienceStatus,
  PayoutStatus,
} from "@workspace/shared/constants";
import { cn } from "@workspace/ui";

import type { UiLabels } from "./ui-labels";

type Tone = "success" | "warning" | "danger" | "neutral" | "quiet";

const TONE_CLASS: Record<Tone, string> = {
  success: "bg-success/12 text-success",
  warning: "bg-warning/12 text-warning",
  danger: "bg-destructive/10 text-destructive",
  neutral: "bg-secondary text-secondary-foreground",
  quiet: "text-muted-foreground border-border border",
};

const BOOKING_TONE: Record<BookingStatus, Tone> = {
  [BookingStatus.PENDING_PAYMENT]: "warning",
  [BookingStatus.CONFIRMED]: "success",
  [BookingStatus.CANCELLED]: "danger",
  [BookingStatus.COMPLETED]: "neutral",
  [BookingStatus.EXPIRED]: "quiet",
};

const LISTING_TONE: Record<ExperienceStatus, Tone> = {
  [ExperienceStatus.DRAFT]: "quiet",
  [ExperienceStatus.PENDING]: "warning",
  [ExperienceStatus.APPROVED]: "success",
  [ExperienceStatus.REJECTED]: "danger",
  [ExperienceStatus.PAUSED]: "neutral",
  [ExperienceStatus.ARCHIVED]: "quiet",
};

const PAYOUT_TONE: Record<PayoutStatus, Tone> = {
  [PayoutStatus.PENDING]: "warning",
  [PayoutStatus.PAID]: "success",
  [PayoutStatus.REJECTED]: "danger",
};

type StatusBadgeProps = Omit<React.ComponentProps<"span">, "children"> & {
  readonly ui: UiLabels;
} & (
    | { readonly kind: "booking"; readonly status: BookingStatus }
    | { readonly kind: "listing"; readonly status: ExperienceStatus }
    | { readonly kind: "payout"; readonly status: PayoutStatus }
  );

const resolve = (props: StatusBadgeProps): { tone: Tone; label: string } => {
  switch (props.kind) {
    case "booking":
      return {
        tone: BOOKING_TONE[props.status],
        label: props.ui.status.booking[props.status],
      };
    case "listing":
      return {
        tone: LISTING_TONE[props.status],
        label: props.ui.status.listing[props.status],
      };
    case "payout":
      return {
        tone: PAYOUT_TONE[props.status],
        label: props.ui.status.payout[props.status],
      };
  }
};

/**
 * Booking, listing and payout status. Colour is never the only signal: the label always shows,
 * and the dot shape is the same for every tone.
 */
export const StatusBadge = (props: StatusBadgeProps) => {
  const { tone, label } = resolve(props);
  const { ui: _ui, kind: _kind, status: _status, className, ...rest } = props;

  return (
    <span
      className={cn(
        "type-caption inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 font-medium whitespace-nowrap",
        TONE_CLASS[tone],
        className,
      )}
      {...rest}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
};
