"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import { toast } from "sonner";
import { Copy, LifeBuoy, Ticket } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useVybe } from "@/lib/store";
import { get } from "@/lib/api";
import { LegalLink } from "./LegalDialogs";
import type { BookingDTO } from "@/lib/types";

// ---------- [B-13/R42] tiny module store (the LegalDialogs pattern) so the
// Footer, the Trips rows, and the legal-dialog footer can all open the help
// surface. Before this dialog the entire support surface was a plain-text
// email address inside the Terms/Privacy footers — no context, no copy. ----------

interface HelpState {
  open: boolean;
  code: string | null; // explicit booking code handed in by the caller (a Trips row)
  show: (code?: string) => void;
  hide: () => void;
}

export const useHelpDialog = create<HelpState>((set) => ({
  open: false,
  code: null,
  show: (code) => set({ open: true, code: code ?? null }),
  hide: () => set({ open: false, code: null }),
}));

// [C-F6] clipboard writes can fail or be absent: verify before toasting
// (same guard as the BookingModal code copy)
async function copyText(text: string, okMsg: string) {
  try {
    if (!navigator.clipboard) throw new Error("Clipboard unavailable");
    await navigator.clipboard.writeText(text);
    toast.success(okMsg);
  } catch {
    toast.error("Couldn't copy — select the text and copy it manually");
  }
}

export function HelpDialog() {
  const open = useHelpDialog((s) => s.open);
  const code = useHelpDialog((s) => s.code);
  const hide = useHelpDialog((s) => s.hide);
  const user = useVybe((s) => s.user);

  // [R50, R48-c propagation] this Dialog is controlled from the module store
  // and never renders a DialogTrigger, so Radix's default close-focus path
  // (preventDefault + triggerRef.focus()) is a no-op here and Escape/cancel
  // strands keyboard users on <body>. Capture the opener while the dialog
  // opens (layout effect: it runs before Radix's passive mount-focus steals
  // activeElement) and refocus it on close if it still exists. [R50 reviewer
  // W4 correction] a Trips-row kebab "Get help" ITEM does NOT stay mounted
  // (Radix focuses menu items on hover and unmounts the menu before this
  // effect runs) — that path no-ops to <body> like any dead opener; the
  // restore genuinely works for the mounted openers (footer/legal-dialog
  // links). If the surface behind navigated away the restore also no-ops
  // gracefully (the accepted R48 W2 behavior). preventScroll: restoring
  // focus must never fight the dialog-close scroll. The iso pattern keeps
  // SSR clean (useLayoutEffect warns when server-rendered).
  const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
  const openerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!open) return;
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);

  // Resolved booking code, three tiers: (a) the explicit code a Trips row
  // hands in; (b) signed-in with no code → the user's most recent booking
  // (GET /api/bookings is createdAt-desc, guestId-scoped, so data[0] is the
  // latest — no new endpoint, no cross-user exposure); (c) guests and
  // booking-less accounts get the honest fallback copy. The dialog never
  // fabricates a code and never claims a message was sent.
  const [resolvedCode, setResolvedCode] = useState<string | null>(null);
  const [codeLoading, setCodeLoading] = useState(false);
  // [R42-R W2] a transient lookup failure is NOT the same state as "no
  // bookings" — the fallback copy must not present absence when the fetch
  // merely failed
  const [codeError, setCodeError] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCodeError(false);
    if (code !== null) {
      setResolvedCode(code);
      setCodeLoading(false);
      return;
    }
    if (!user) {
      setResolvedCode(null);
      setCodeLoading(false);
      return;
    }
    let cancelled = false;
    setCodeLoading(true);
    void get<BookingDTO[]>("/api/bookings")
      .then((data) => {
        if (!cancelled) setResolvedCode(data[0]?.code ?? null);
      })
      .catch(() => {
        // silent-fail: support stays reachable without the code
        if (!cancelled) {
          setResolvedCode(null);
          setCodeError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setCodeLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, code, user]);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && hide()}>
      <DialogContent
        // [R50, R48-c propagation] replace Radix's no-trigger no-op (focus
        // lands on <body>) with the captured opener; composeEventHandlers
        // skips Radix's own handler once we preventDefault
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const opener = openerRef.current;
          if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
        }}
        className="rounded-3xl sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display">
            {/* [R42-R W3] decorative icon aria-hidden, matching every other
                icon in the surface */}
            <LifeBuoy size={18} className="text-primary" aria-hidden /> Contact support
          </DialogTitle>
          <DialogDescription>
            One address for bookings, payments, listings, and account questions.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Email us</p>
              <p className="truncate font-semibold text-foreground">support@vybe.io</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="relative shrink-0 rounded-full before:absolute before:-inset-y-2 before:rounded-full before:content-['']"
              onClick={() => void copyText("support@vybe.io", "Support email copied")}
            >
              <Copy size={13} className="me-1" aria-hidden /> Copy
            </Button>
          </div>

          {codeLoading ? (
            <div
              className="rounded-xl border-2 border-dashed border-primary/50 bg-accent/40 px-4 py-3"
              role="status"
              aria-busy="true"
              aria-label="Looking up your latest booking code"
            >
              <div className="vybe-skeleton h-5 w-36 rounded" />
            </div>
          ) : resolvedCode ? (
            <div>
              <div className="flex items-center justify-between gap-3 rounded-xl border-2 border-dashed border-primary/50 bg-accent/40 px-4 py-3">
                <p className="flex min-w-0 items-center gap-2 font-display text-lg font-bold tracking-wider">
                  <Ticket size={17} className="shrink-0 text-primary" aria-hidden />
                  <span className="font-mono">{resolvedCode}</span>
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="relative shrink-0 rounded-full before:absolute before:-inset-y-2 before:rounded-full before:content-['']"
                  onClick={() => void copyText(resolvedCode, "Booking code copied")}
                >
                  <Copy size={13} className="me-1" aria-hidden /> Copy
                </Button>
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                Mention this code so we can find your booking straight away.
              </p>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
              {codeError
                ? "Couldn't load your booking code right now — mention the experience or city in your message instead."
                : user
                  ? "No bookings on this account yet — mention the experience or city in your message and we'll take it from there."
                  : "Signed out — mention the experience or city in your message, or sign in first to attach your latest booking code."}
            </p>
          )}

          {/* no invented response-time promises: just where the policy facts live;
              [R45-A12] the pointer is an in-app LegalLink (the AuthModal import)
              instead of dead-end plain text */}
          <p className="text-xs leading-relaxed text-muted-foreground">
            Cancellation windows and refund tiers are in the{" "}
            <LegalLink doc="terms">Terms of Service</LegalLink>.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
