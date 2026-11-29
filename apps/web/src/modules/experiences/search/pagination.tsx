import { formatNumber } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

import { TurboLink } from "~/modules/common/turbo-link";

import type { TFunction } from "@workspace/i18n";

interface PaginationProps {
  readonly t: TFunction<"experiences">;
  readonly locale: string;
  readonly page: number;
  readonly totalPages: number;
  readonly hrefFor: (page: number) => string;
}

/** Pages to show: first, last and a window around the current one. */
const getPages = (page: number, totalPages: number) => {
  const pages = new Set([1, totalPages, page - 1, page, page + 1]);

  return [...pages]
    .filter((item) => item >= 1 && item <= totalPages)
    .sort((a, b) => a - b);
};

const itemClass =
  "type-small type-numeric grid h-11 min-w-11 place-items-center rounded-lg px-3 font-medium transition-colors duration-150";

/** Real links, so every page of results can be opened, shared and crawled. */
export const Pagination = ({
  t,
  locale,
  page,
  totalPages,
  hrefFor,
}: PaginationProps) => {
  if (totalPages <= 1) return null;

  const pages = getPages(page, totalPages);

  return (
    <nav
      aria-label={t("pagination.label")}
      className="flex flex-wrap items-center justify-center gap-1.5"
    >
      {page > 1 && (
        <TurboLink
          href={hrefFor(page - 1)}
          rel="prev"
          className={cn(itemClass, "hover:bg-accent gap-1.5 border")}
        >
          <span className="flex items-center gap-1.5">
            <Icons.ChevronLeft aria-hidden className="size-4 rtl:rotate-180" />
            {t("pagination.previous")}
          </span>
        </TurboLink>
      )}
      <ul className="flex items-center gap-1.5">
        {pages.map((item, index) => {
          const previous = pages[index - 1];
          const hasGap = previous !== undefined && item - previous > 1;
          const label = formatNumber(item, { locale });

          return (
            <li key={item} className="flex items-center gap-1.5">
              {hasGap && (
                <span aria-hidden className="text-muted-foreground px-1">
                  …
                </span>
              )}
              {item === page ? (
                <span
                  aria-current="page"
                  aria-label={t("pagination.status", {
                    page: label,
                    total: formatNumber(totalPages, { locale }),
                  })}
                  className={cn(itemClass, "bg-foreground text-background")}
                >
                  {label}
                </span>
              ) : (
                <TurboLink
                  href={hrefFor(item)}
                  aria-label={t("pagination.page", { page: label })}
                  className={cn(itemClass, "hover:bg-accent")}
                >
                  {label}
                </TurboLink>
              )}
            </li>
          );
        })}
      </ul>
      {page < totalPages && (
        <TurboLink
          href={hrefFor(page + 1)}
          rel="next"
          className={cn(itemClass, "hover:bg-accent border")}
        >
          <span className="flex items-center gap-1.5">
            {t("pagination.next")}
            <Icons.ChevronRight aria-hidden className="size-4 rtl:rotate-180" />
          </span>
        </TurboLink>
      )}
    </nav>
  );
};
