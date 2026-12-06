import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

import type { TFunction } from "@workspace/i18n";

interface VerifiedHostBadgeProps {
  readonly t: TFunction<"experiences">;
  /** Also show the one-line explanation (detail page, profile). Cards keep it short. */
  readonly withHint?: boolean;
  readonly className?: string;
}

/**
 * The public "Verified host" mark (#121). Shown only when the API says
 * `isVerified`; the wording matches the trust page and what admins check.
 */
export const VerifiedHostBadge = ({
  t,
  withHint = false,
  className,
}: VerifiedHostBadgeProps) => (
  <span className={cn("flex flex-col gap-1", className)}>
    <span className="type-small text-primary inline-flex items-center gap-1 font-medium">
      <Icons.BadgeCheck aria-hidden className="size-4 shrink-0" />
      {t("verifiedHost.label")}
    </span>
    {withHint && (
      <span className="type-small text-muted-foreground text-pretty">
        {t("verifiedHost.hint")}
      </span>
    )}
  </span>
);
