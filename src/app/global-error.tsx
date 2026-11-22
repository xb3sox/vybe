"use client";

import { RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import "./globals.css";

// Global error boundary (F-5): renders when the root layout itself fails,
// so it must own its own <html>/<body> shell.
export default function GlobalError({
  reset,
}: {
  reset: () => void;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased bg-background text-foreground">
        <main className="grid min-h-dvh place-items-center bg-background px-4 py-16 sm:px-6">
          <div className="w-full max-w-md rounded-3xl border border-dashed border-border bg-card p-10 text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-flame-gradient">
              <TriangleAlert size={24} className="text-white" aria-hidden />
            </span>
            <h1 className="mt-4 font-display text-2xl font-bold tracking-tight">
              Something glitched on our side
            </h1>
            <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">
              An unexpected error interrupted the vibe. Give it another shot: your data is safe.
            </p>
            <Button variant="flame" className="mt-6 w-full rounded-full" onClick={reset}>
              <RefreshCw size={16} aria-hidden />
              Try again
            </Button>
          </div>
        </main>
      </body>
    </html>
  );
}
