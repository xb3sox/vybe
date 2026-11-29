"use client";

import { useSelectedLayoutSegment } from "next/navigation";

import { cn } from "@workspace/ui";

import { ThreadList } from "./thread-list";

import type { ThreadsData } from "./lib/server";

/**
 * Two panes on desktop (list + open conversation); on a phone one at a time: the list, then the
 * conversation once one is open. The tab bar stays for the list and steps aside in a conversation
 * so the composer owns the bottom edge.
 */
export const InboxShell = ({
  threads,
  children,
}: {
  threads: ThreadsData | null;
  children: React.ReactNode;
}) => {
  const open = useSelectedLayoutSegment() !== null;

  return (
    <div className="mx-auto w-full max-w-[1280px] md:px-6 md:py-4 lg:px-8">
      <div
        className={cn(
          "bg-card flex overflow-hidden md:h-[calc(100dvh-4.5rem-2rem)] md:rounded-xl md:border",
          open
            ? "h-[calc(100dvh-4rem)]"
            : "h-[calc(100dvh-4rem-3.5rem-env(safe-area-inset-bottom))]",
        )}
      >
        <aside
          className={cn(
            "min-w-0 flex-col md:flex md:w-[22rem] md:shrink-0 md:border-e",
            open ? "hidden" : "flex w-full",
          )}
        >
          <ThreadList initial={threads} />
        </aside>
        <section
          className={cn(
            "min-w-0 flex-1 flex-col md:flex",
            open ? "flex" : "hidden",
          )}
        >
          {children}
        </section>
      </div>
    </div>
  );
};
