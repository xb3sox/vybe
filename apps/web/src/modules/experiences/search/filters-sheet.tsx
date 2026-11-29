"use client";

import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";

import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@workspace/ui-web/sheet";

interface FiltersSheetProps {
  readonly label: string;
  readonly title: string;
  /** Number shown on the trigger when filters are on. */
  readonly count: number;
  /** The server-rendered filter form. */
  readonly children: React.ReactNode;
}

/** Phone-sized filter sheet. It closes itself once the URL (the search) changes. */
export const FiltersSheet = ({
  label,
  title,
  count,
  children,
}: FiltersSheetProps) => {
  const query = useSearchParams().toString();
  const [openFor, setOpenFor] = useState<string | null>(null);
  /* Focus lands on the title, not the search field: no keyboard popping up on open. */
  const titleRef = useRef<HTMLHeadingElement>(null);

  return (
    <Sheet
      open={openFor === query}
      onOpenChange={(open) => setOpenFor(open ? query : null)}
    >
      <SheetTrigger
        className={buttonVariants({
          variant: "outline",
          className: "h-11 rounded-lg px-4",
        })}
      >
        <Icons.Filter aria-hidden className="size-4" />
        {label}
        {count > 0 && (
          <span className="bg-primary text-primary-foreground type-caption type-numeric grid min-w-5 place-items-center rounded-full px-1.5 font-medium">
            {count}
          </span>
        )}
      </SheetTrigger>
      <SheetContent
        side="bottom"
        initialFocus={titleRef}
        className="max-h-[88dvh] gap-0 rounded-t-xl pb-[env(safe-area-inset-bottom)]"
      >
        <SheetHeader className="border-b">
          <SheetTitle
            ref={titleRef}
            tabIndex={-1}
            className="type-h3 outline-none"
          >
            {title}
          </SheetTitle>
        </SheetHeader>
        <div className="overflow-y-auto px-4 pt-5">{children}</div>
      </SheetContent>
    </Sheet>
  );
};
