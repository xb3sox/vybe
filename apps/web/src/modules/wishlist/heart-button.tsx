"use client";

import { useTranslation } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Heart } from "@workspace/ui-web/icon-set";

interface HeartButtonProps {
  readonly title: string;
  readonly saved: boolean;
  readonly onClick: () => void;
  readonly className?: string;
}

/** The wishlist heart itself, shared by the guest and the member version. */
export const HeartButton = ({
  title,
  saved,
  onClick,
  className,
}: HeartButtonProps) => {
  const { t } = useTranslation("wishlist");

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={saved}
      aria-label={t(saved ? "save.remove" : "save.add", { title })}
      className={cn(
        "bg-card/90 text-foreground hover:text-primary grid size-11 place-items-center rounded-full shadow-sm backdrop-blur-sm transition-colors duration-150",
        className,
      )}
    >
      <Heart
        aria-hidden
        className={cn("size-5", saved && "text-primary fill-current")}
      />
    </button>
  );
};
