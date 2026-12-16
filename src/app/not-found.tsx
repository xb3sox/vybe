import Link from "next/link";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";

// Branded 404 (F-5) — never a dead end.
export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-16 sm:px-6">
      <div className="w-full max-w-md rounded-3xl border border-dashed border-border bg-card p-10 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-muted">
          <Compass size={24} className="text-foreground" aria-hidden />
        </span>
        <p className="mt-4 font-display text-sm font-bold uppercase tracking-widest text-primary">
          404
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight">
          This vibe doesn&apos;t exist
        </h1>
        <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">
          The page you are looking for wandered off. Head back home and find a better one.
        </p>
        {/* asChild renders the Link with button styling — no <button> nested inside <a> (A5-7) */}
        <Button asChild variant="flame" className="mt-6 w-full rounded-full">
          <Link href="/">Back to VYBE</Link>
        </Button>
      </div>
    </main>
  );
}
