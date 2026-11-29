import { cn } from "@workspace/ui";

export type PillTone = "success" | "warning" | "danger" | "neutral" | "quiet";

const TONE_CLASS: Record<PillTone, string> = {
  success: "bg-success/12 text-success",
  warning: "bg-warning/12 text-warning",
  danger: "bg-destructive/10 text-destructive",
  neutral: "bg-secondary text-secondary-foreground",
  quiet: "text-muted-foreground border-border border",
};

interface PillProps extends React.ComponentProps<"span"> {
  readonly tone?: PillTone;
}

/** Small status label. Colour never carries the meaning alone: the text always shows. */
export const Pill = ({
  tone = "neutral",
  className,
  children,
  ...props
}: PillProps) => (
  <span
    className={cn(
      "type-caption inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 font-medium whitespace-nowrap",
      TONE_CLASS[tone],
      className,
    )}
    {...props}
  >
    <span aria-hidden className="size-1.5 rounded-full bg-current" />
    {children}
  </span>
);
