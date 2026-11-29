import { Locale } from "@workspace/i18n";
import { cn } from "@workspace/ui";

interface LogoMarkProps extends React.ComponentProps<"svg"> {
  /** Plays the signature "dot drops into the bowl" once. Keep it for success moments. */
  readonly animated?: boolean;
}

/** The bowl and dot. Takes the current text colour; defaults to the brand terracotta. */
export const LogoMark = ({ className, animated, ...props }: LogoMarkProps) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden
    className={cn("text-primary size-8 shrink-0", className)}
    {...props}
  >
    <path
      d="M13 19C17 37 24 51 32 51C40 51 47 37 51 19"
      stroke="currentColor"
      strokeWidth="9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle
      cx="32"
      cy="17"
      r="6.5"
      fill="currentColor"
      className={cn({ "vybe-dot-drop": animated })}
    />
  </svg>
);

const WORDMARK = {
  [Locale.EN]: "vybe",
  [Locale.AR]: "فايب",
} as const;

interface LogoProps extends React.ComponentProps<"span"> {
  /** `full` = mark + wordmark, `mark` = mark only (use under 96px wide). */
  readonly variant?: "full" | "mark";
  /** Force a lockup. Without it the wordmark follows the page direction. */
  readonly locale?: string;
  readonly size?: "sm" | "md" | "lg";
  readonly animated?: boolean;
  /** Accessible name. Omit when a parent link already has one. */
  readonly label?: string;
}

const SIZES = {
  sm: { mark: "size-6", word: "text-xl", gap: "gap-1.5" },
  md: { mark: "size-8", word: "text-[1.625rem]", gap: "gap-2" },
  lg: { mark: "size-12", word: "text-[2.5rem]", gap: "gap-3" },
} as const;

const Wordmark = ({
  locale,
  className,
}: {
  locale: Locale;
  className?: string;
}) => (
  <span
    lang={locale}
    className={cn(
      "font-heading text-foreground leading-none font-semibold",
      locale === Locale.EN && "-translate-y-[0.04em] tracking-[-0.02em]",
      locale === Locale.AR && "-translate-y-[0.1em]",
      className,
    )}
  >
    {WORDMARK[locale]}
  </span>
);

/**
 * Vybe logo. The Arabic lockup mirrors on its own: mark first, wordmark after, and the
 * page direction puts the mark on the right in Arabic.
 */
export const Logo = ({
  variant = "full",
  locale,
  size = "md",
  animated,
  label,
  className,
  ...props
}: LogoProps) => {
  const s = SIZES[size];
  const forced =
    locale === Locale.AR || locale === Locale.EN ? locale : undefined;

  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      dir={forced ? (forced === Locale.AR ? "rtl" : "ltr") : undefined}
      className={cn("inline-flex shrink-0 items-center", s.gap, className)}
      {...props}
    >
      <LogoMark className={s.mark} animated={animated} />
      {variant === "full" &&
        (forced ? (
          <Wordmark locale={forced} className={s.word} />
        ) : (
          /*
           * Visibility sits on wrappers without `lang`: Tailwind's `rtl:` also matches
           * `:lang(ar)`, so it must not be on the Arabic wordmark itself.
           */
          <span aria-hidden={label ? true : undefined} className="contents">
            <span className="flex items-center rtl:hidden">
              <Wordmark locale={Locale.EN} className={s.word} />
            </span>
            <span className="hidden items-center rtl:flex">
              <Wordmark locale={Locale.AR} className={s.word} />
            </span>
          </span>
        ))}
    </span>
  );
};
