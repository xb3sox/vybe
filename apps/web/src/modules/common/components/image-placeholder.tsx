import { cn } from "@workspace/ui";

const TONES = {
  sand: "tone-sand",
  henna: "tone-henna",
  dusk: "tone-dusk",
  clay: "tone-clay",
} as const;

export type PlaceholderTone = keyof typeof TONES;

const TONE_NAMES = Object.keys(TONES) as PlaceholderTone[];

interface ImagePlaceholderProps extends React.ComponentProps<"div"> {
  /** Any stable string (listing id or slug). The same seed always gets the same tone. */
  readonly seed?: string;
  readonly tone?: PlaceholderTone;
  /** Accessible name. Without it the placeholder is decorative. */
  readonly label?: string;
}

const toneFromSeed = (seed: string): PlaceholderTone => {
  let hash = 0;
  for (const char of seed) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 9973;
  }

  return TONE_NAMES[hash % TONE_NAMES.length] ?? "sand";
};

/**
 * Stands in for a photo that does not exist yet (listings have no photos at launch).
 * Brand-toned and patterned, so a missing photo never reads as an error.
 * Size it from outside: `className="aspect-4/3 rounded-xl"`. Children sit centred on top.
 */
export const ImagePlaceholder = ({
  seed = "",
  tone,
  label,
  className,
  children,
  ...props
}: ImagePlaceholderProps) => (
  <div
    role={label ? "img" : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
    className={cn(
      "bg-secondary relative isolate overflow-hidden",
      TONES[tone ?? toneFromSeed(seed)],
      className,
    )}
    {...props}
  >
    <div className="pattern-majlis absolute inset-0 -z-10" />
    {children && (
      <div className="text-accent-foreground absolute inset-0 grid place-items-center">
        {children}
      </div>
    )}
  </div>
);
