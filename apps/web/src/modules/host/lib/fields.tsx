import { cn } from "@workspace/ui";

/*
 * Form building blocks for the host area. Native controls on purpose: they
 * open the platform keyboards and pickers on phones. 48px tall, 16px text
 * (no zoom on iOS), logical spacing so they mirror in Arabic.
 */

export const controlClass =
  "border-input bg-card text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive min-h-12 w-full min-w-0 rounded-lg border px-3 text-base outline-none transition-shadow duration-150 focus-visible:ring-[3px] disabled:opacity-60";

interface FieldProps {
  readonly id: string;
  readonly label: React.ReactNode;
  readonly hint?: React.ReactNode;
  /** Shown instead of the hint, in the error colour. */
  readonly error?: React.ReactNode;
  readonly className?: string;
  readonly children: React.ReactNode;
}

/** Label + control + one line of help or error, wired for screen readers by id. */
export const Field = ({
  id,
  label,
  hint,
  error,
  className,
  children,
}: FieldProps) => (
  <div className={cn("flex flex-col gap-1.5", className)}>
    <label htmlFor={id} className="type-small text-foreground font-medium">
      {label}
    </label>
    {children}
    {error ? (
      <p
        id={`${id}-note`}
        role="alert"
        className="type-caption text-destructive"
      >
        {error}
      </p>
    ) : (
      hint && (
        <p id={`${id}-note`} className="type-caption text-muted-foreground">
          {hint}
        </p>
      )
    )}
  </div>
);

export const TextInput = ({
  className,
  ...props
}: React.ComponentProps<"input">) => (
  <input
    aria-describedby={props.id ? `${props.id}-note` : undefined}
    className={cn(controlClass, className)}
    {...props}
  />
);

export const TextArea = ({
  className,
  ...props
}: React.ComponentProps<"textarea">) => (
  <textarea
    aria-describedby={props.id ? `${props.id}-note` : undefined}
    className={cn(controlClass, "min-h-28 py-3 leading-relaxed", className)}
    {...props}
  />
);

export const SelectInput = ({
  className,
  children,
  ...props
}: React.ComponentProps<"select">) => (
  <select className={cn(controlClass, "pe-8", className)} {...props}>
    {children}
  </select>
);

/** A toggle that reads as a chip: for weekdays and audience tags. */
export const ChipToggle = ({
  isOn,
  className,
  ...props
}: React.ComponentProps<"button"> & { readonly isOn: boolean }) => (
  <button
    type="button"
    aria-pressed={isOn}
    className={cn(
      "type-small focus-visible:ring-ring/50 min-h-11 rounded-full border px-4 font-medium transition-colors duration-150 outline-none focus-visible:ring-[3px]",
      isOn
        ? "bg-accent text-accent-foreground border-primary"
        : "bg-card text-foreground border-input",
      className,
    )}
    {...props}
  />
);

/** A quiet bordered block: one group of related content. */
export const Panel = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div
    className={cn(
      "bg-card text-card-foreground flex flex-col gap-4 rounded-xl border p-4 sm:p-5",
      className,
    )}
    {...props}
  />
);

/**
 * Riyals typed by a host ("4188" or "4188.80") → integer halalas. Parsed as
 * digits, never as a float; anything else is 0.
 */
export const sarToHalalas = (value: string) => {
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return 0;

  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
};

/** Integer halalas → the plain riyal text a host edits ("4188.80", "50"). */
export const halalasToSar = (halalas: number) => {
  const whole = Math.floor(halalas / 100);
  const rest = halalas % 100;

  return rest === 0
    ? String(whole)
    : `${whole}.${String(rest).padStart(2, "0")}`;
};

/**
 * An optional price field: empty → null (use the listing price), riyals →
 * halalas, anything else → NaN so the shared schema refuses it (never "free").
 */
export const optionalSarToHalalas = (value: string) => {
  const text = value.trim();
  if (text === "") return null;

  return /^\d{1,7}(?:\.\d{1,2})?$/.test(text) ? sarToHalalas(text) : Number.NaN;
};

export const toInt = (value: string, fallback = 0) => {
  const parsed = Number.parseInt(value.replaceAll(/[^\d]/g, ""), 10);
  return Number.isSafeInteger(parsed) ? parsed : fallback;
};
