import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { TurboLink } from "~/modules/common/turbo-link";

interface PaginationProps {
  readonly page: number;
  readonly perPage: number;
  readonly total: number;
  readonly hrefFor: (page: number) => string;
  readonly labels: {
    readonly previous: string;
    readonly next: string;
    /** Already filled in, e.g. "Page 2 of 5, 93 results". */
    readonly summary: string;
  };
}

/** Previous / next links (plain navigation: works without JavaScript). */
export const Pagination = ({
  page,
  perPage,
  total,
  hrefFor,
  labels,
}: PaginationProps) => {
  const pages = Math.max(1, Math.ceil(total / perPage));
  const link = buttonVariants({ variant: "outline", size: "sm" });
  const off = "pointer-events-none opacity-50";

  return (
    <nav
      aria-label={labels.summary}
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <p className="type-small text-muted-foreground type-numeric">
        {labels.summary}
      </p>
      <div className="flex items-center gap-2">
        <TurboLink
          href={hrefFor(Math.max(1, page - 1))}
          aria-disabled={page <= 1}
          tabIndex={page <= 1 ? -1 : undefined}
          className={cn(link, page <= 1 && off)}
        >
          <Icons.ChevronLeft className="rtl:rotate-180" aria-hidden />
          {labels.previous}
        </TurboLink>
        <TurboLink
          href={hrefFor(Math.min(pages, page + 1))}
          aria-disabled={page >= pages}
          tabIndex={page >= pages ? -1 : undefined}
          className={cn(link, page >= pages && off)}
        >
          {labels.next}
          <Icons.ChevronRight className="rtl:rotate-180" aria-hidden />
        </TurboLink>
      </div>
    </nav>
  );
};
