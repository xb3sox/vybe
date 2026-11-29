import { cn } from "@workspace/ui";

interface StatCardProps extends React.ComponentProps<"div"> {
  readonly label: React.ReactNode;
  /** Already formatted (`formatMoney`, `formatNumber`). */
  readonly value: React.ReactNode;
  /** One line of context under the value. */
  readonly hint?: React.ReactNode;
  /** Colours the hint. Use only when the change is clearly good or bad. */
  readonly trend?: "up" | "down" | "flat";
  readonly icon?: React.ReactNode;
}

const TREND = {
  up: "text-success",
  down: "text-destructive",
  flat: "text-muted-foreground",
} as const;

/** One number with its label, for host and admin dashboards. */
export const StatCard = ({
  label,
  value,
  hint,
  trend = "flat",
  icon,
  className,
  ...props
}: StatCardProps) => (
  <div
    className={cn(
      "bg-card text-card-foreground flex flex-col gap-3 rounded-xl border p-5",
      className,
    )}
    {...props}
  >
    <div className="flex items-center justify-between gap-3">
      <p className="type-small text-muted-foreground">{label}</p>
      {icon && (
        <span
          aria-hidden
          className="text-muted-foreground shrink-0 [&_svg]:size-4.5"
        >
          {icon}
        </span>
      )}
    </div>
    <p className="font-heading type-numeric text-foreground text-[1.75rem] leading-none font-semibold">
      {value}
    </p>
    {hint && <p className={cn("type-caption", TREND[trend])}>{hint}</p>}
  </div>
);
