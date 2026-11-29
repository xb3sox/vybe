import { cn } from "@workspace/ui";

import { TurboLink } from "~/modules/common/turbo-link";

export interface FilterTab {
  readonly key: string;
  readonly label: string;
  readonly href: string;
  readonly active: boolean;
  readonly count?: number;
}

/** Queue tabs as links (a filter is a URL: shareable, back-button friendly). */
export const FilterTabs = ({
  label,
  tabs,
}: {
  readonly label: string;
  readonly tabs: readonly FilterTab[];
}) => (
  <nav aria-label={label} className="-mx-1 overflow-x-auto px-1 pb-1">
    <ul className="flex w-max gap-2">
      {tabs.map((tab) => (
        <li key={tab.key}>
          <TurboLink
            href={tab.href}
            aria-current={tab.active ? "page" : undefined}
            className={cn(
              "type-small inline-flex min-h-11 items-center gap-2 rounded-full border px-4 font-medium whitespace-nowrap transition-colors",
              tab.active
                ? "bg-accent text-accent-foreground border-transparent"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {tab.label}
            {tab.count !== undefined && (
              <span className="type-numeric type-caption">{tab.count}</span>
            )}
          </TurboLink>
        </li>
      ))}
    </ul>
  </nav>
);
