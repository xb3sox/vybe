"use client";

import { formatNumber } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

/** − n + control for a party size. 44px targets, live value for screen readers. */
export const GuestStepper = ({
  id,
  value,
  min,
  max,
  locale,
  label,
  decreaseLabel,
  increaseLabel,
  disabled,
  onChange,
}: {
  id: string;
  value: number;
  min: number;
  max: number;
  locale: string;
  label: string;
  decreaseLabel: string;
  increaseLabel: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}) => (
  <div className="flex items-center justify-between gap-4">
    <span id={`${id}-label`} className="type-body text-foreground font-medium">
      {label}
    </span>
    <div
      role="group"
      aria-labelledby={`${id}-label`}
      className="flex items-center gap-3"
    >
      <Button
        type="button"
        variant="outline"
        size="icon-lg"
        className="rounded-full"
        aria-label={decreaseLabel}
        disabled={disabled || value <= min}
        onClick={() => onChange(value - 1)}
      >
        <Icons.Minus aria-hidden className="size-4" />
      </Button>
      <output
        aria-live="polite"
        className="type-h3 type-numeric text-foreground min-w-8 text-center"
      >
        {formatNumber(value, { locale })}
      </output>
      <Button
        type="button"
        variant="outline"
        size="icon-lg"
        className="rounded-full"
        aria-label={increaseLabel}
        disabled={disabled || value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Icons.Plus aria-hidden className="size-4" />
      </Button>
    </div>
  </div>
);
