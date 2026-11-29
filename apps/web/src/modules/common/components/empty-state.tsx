import { cn } from "@workspace/ui";

interface EmptyStateProps extends Omit<React.ComponentProps<"div">, "title"> {
  readonly title: React.ReactNode;
  readonly description?: React.ReactNode;
  /** One next step, usually a button that starts with a verb. */
  readonly action?: React.ReactNode;
  /** Replaces the default open-seat mark (pass a lucide icon at `size-8`). */
  readonly icon?: React.ReactNode;
  readonly headingLevel?: "h2" | "h3";
  readonly size?: "md" | "lg";
}

/** The Vybe bowl with its dot lifted out: a seat that is still open. */
const OpenSeat = () => (
  <svg viewBox="0 0 64 64" fill="none" aria-hidden className="size-12">
    <path
      d="M13 22C17 40 24 54 32 54C40 54 47 40 51 22"
      stroke="currentColor"
      strokeWidth="6"
      strokeLinecap="round"
    />
    <circle
      cx="32"
      cy="12"
      r="5.5"
      stroke="currentColor"
      strokeWidth="3"
      strokeDasharray="1 6"
      strokeLinecap="round"
    />
  </svg>
);

/** Says what is missing, why, and what to do next. Never a blank box. */
export const EmptyState = ({
  title,
  description,
  action,
  icon,
  headingLevel: Heading = "h2",
  size = "md",
  className,
  ...props
}: EmptyStateProps) => (
  <div
    className={cn(
      "mx-auto flex w-full max-w-md flex-col items-center text-center",
      size === "lg" ? "gap-5 py-20" : "gap-4 py-12",
      className,
    )}
    {...props}
  >
    <div className="bg-accent text-accent-foreground grid size-20 place-items-center rounded-full">
      {icon ?? <OpenSeat />}
    </div>
    <div className="flex flex-col gap-1.5">
      <Heading className="type-h3 text-foreground">{title}</Heading>
      {description && (
        <p className="type-body text-muted-foreground text-pretty">
          {description}
        </p>
      )}
    </div>
    {action && <div className="mt-1">{action}</div>}
  </div>
);
