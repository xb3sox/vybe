"use client";

import { useEffect, useRef, useState } from "react";

import { Icons } from "@workspace/ui-web/icons";

import { foldText } from "./faq";

interface FaqFilterProps {
  readonly labels: {
    readonly label: string;
    readonly placeholder: string;
    /** Contains `{count}` where the number goes. */
    readonly count: string;
    readonly empty: string;
    readonly clear: string;
  };
  /** The server-rendered questions: each one carries `data-faq`, each group `data-faq-group`. */
  readonly children: React.ReactNode;
}

/**
 * Search over questions that are already in the page. It only hides what does not
 * match, so the full list works (and is indexed) without JavaScript.
 */
export const FaqFilter = ({ labels, children }: FaqFilterProps) => {
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState<number | null>(null);

  const apply = (value: string) => {
    setQuery(value);
    const needle = foldText(value);
    let count = 0;

    for (const group of list.current?.querySelectorAll<HTMLElement>(
      "[data-faq-group]",
    ) ?? []) {
      let groupCount = 0;
      for (const item of group.querySelectorAll<HTMLElement>("[data-faq]")) {
        const isMatch = (item.dataset.faq ?? "").includes(needle);
        item.hidden = !isMatch;
        if (isMatch) groupCount += 1;
      }
      group.hidden = groupCount === 0;
      count += groupCount;
    }

    setShown(needle ? count : null);
  };

  /*
   * A category link (`#help-...`) may point at a group the search has hidden.
   * Clicking one clears the search first, so the browser can scroll to the group.
   */
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const id = event.target.closest("a")?.hash.slice(1);
      if (id && document.getElementById(id)?.hidden) apply("");
    };
    document.addEventListener("click", onClick);

    return () => document.removeEventListener("click", onClick);
  });

  return (
    <div className="flex flex-col gap-8">
      <div role="search" className="flex max-w-xl flex-col gap-2">
        <label
          htmlFor="faq-search"
          className="type-small text-foreground font-medium"
        >
          {labels.label}
        </label>
        <div className="relative">
          <Icons.Search
            aria-hidden
            className="text-muted-foreground pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2"
          />
          <input
            ref={input}
            id="faq-search"
            type="search"
            value={query}
            onChange={(event) => apply(event.target.value)}
            placeholder={labels.placeholder}
            autoComplete="off"
            enterKeyHint="search"
            className="border-input bg-card text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 h-12 w-full rounded-lg border ps-11 pe-11 text-base transition-shadow duration-150 outline-none focus-visible:ring-[3px] [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                apply("");
                /* The button unmounts with the query: hand focus back to the field. */
                input.current?.focus();
              }}
              aria-label={labels.clear}
              className="text-muted-foreground hover:text-foreground absolute end-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-md"
            >
              <Icons.X aria-hidden className="size-4" />
            </button>
          )}
        </div>
        <p
          role="status"
          className="type-small type-numeric text-muted-foreground min-h-6"
        >
          {shown !== null &&
            (shown === 0
              ? labels.empty
              : labels.count.replace("{count}", String(shown)))}
        </p>
      </div>
      <div ref={list} className="flex flex-col gap-10 md:gap-14">
        {children}
      </div>
    </div>
  );
};
