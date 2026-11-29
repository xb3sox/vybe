import { formatNumber } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

import { TurboLink } from "~/modules/common/turbo-link";

interface PagerLabels {
  readonly nav: string;
  readonly previous: string;
  readonly next: string;
  /** Already filled in: "Page 2 of 5". */
  readonly current: string;
}

interface PagerProps {
  readonly page: number;
  readonly totalPages: number;
  readonly hrefFor: (page: number) => string;
  readonly labels: PagerLabels;
  readonly className?: string;
}

const buttonClass =
  "type-small hover:bg-accent inline-flex h-11 items-center gap-1.5 rounded-lg border px-4 font-medium transition-colors duration-150";

/** Previous / next with real links (crawlable, works without JavaScript). */
export const Pager = ({
  page,
  totalPages,
  hrefFor,
  labels,
  className,
}: PagerProps) => {
  if (totalPages <= 1) return null;

  return (
    <nav
      aria-label={labels.nav}
      className={cn(
        "flex flex-wrap items-center justify-between gap-3",
        className,
      )}
    >
      {page > 1 ? (
        <TurboLink href={hrefFor(page - 1)} rel="prev" className={buttonClass}>
          <Icons.ChevronLeft aria-hidden className="size-4 rtl:rotate-180" />
          {labels.previous}
        </TurboLink>
      ) : (
        <span aria-hidden className="h-11 min-w-11" />
      )}
      <p className="type-small type-numeric text-muted-foreground">
        {labels.current}
      </p>
      {page < totalPages ? (
        <TurboLink href={hrefFor(page + 1)} rel="next" className={buttonClass}>
          {labels.next}
          <Icons.ChevronRight aria-hidden className="size-4 rtl:rotate-180" />
        </TurboLink>
      ) : (
        <span aria-hidden className="h-11 min-w-11" />
      )}
    </nav>
  );
};

/** "2" / "5" in the reader's digits. */
export const pageNumbers = (
  page: number,
  total: number,
  locale: string,
): { page: string; total: string } => ({
  page: formatNumber(page, { locale }),
  total: formatNumber(total, { locale }),
});
