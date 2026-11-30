"use client";

import { useEffect, useState } from "react";

import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";
import { ArrowUpRight, Check } from "@workspace/ui-web/icon-set";

interface ShareButtonProps {
  readonly url: string;
  readonly title: string;
  readonly text: string;
  readonly label: string;
  readonly copiedLabel: string;
  readonly className?: string;
}

const COPIED_MS = 2500;

/** Opens the system share sheet where there is one; otherwise copies the link. */
export const ShareButton = ({
  url,
  title,
  text,
  label,
  copiedLabel,
  className,
}: ShareButtonProps) => {
  const [isCopied, setIsCopied] = useState(false);

  useEffect(() => {
    if (!isCopied) return;
    const timer = setTimeout(() => setIsCopied(false), COPIED_MS);

    return () => clearTimeout(timer);
  }, [isCopied]);

  const share = async () => {
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title, text, url });
        return;
      }

      await navigator.clipboard.writeText(url);
      setIsCopied(true);
    } catch {
      /* The guest closed the share sheet, or the clipboard is blocked: nothing to do. */
    }
  };

  return (
    <button
      type="button"
      onClick={share}
      className={cn(
        buttonVariants({ variant: "outline", className: "h-11 rounded-full" }),
        className,
      )}
    >
      {isCopied ? (
        <Check aria-hidden className="size-4" />
      ) : (
        <ArrowUpRight aria-hidden className="size-4" />
      )}
      <span aria-live="polite">{isCopied ? copiedLabel : label}</span>
    </button>
  );
};
