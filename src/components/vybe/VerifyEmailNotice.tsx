"use client";

import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "./bits";
import { useVybe } from "@/lib/store";
import { post } from "@/lib/api";
import { Mail } from "lucide-react";

// [R67] quiet navbar nudge for signed-in unverified users (register no longer
// signs anyone in, so an unverified-but-active session is a normal state now):
// a text pill in the header's control row opens a trigger-less confirm
// AlertDialog (the house HostDashboard/MessagesView pattern) that re-sends the
// verification link. Renders nothing for guests, suspended accounts and users
// whose email is already confirmed.
export function VerifyEmailNotice() {
  const user = useVybe((s) => s.user);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  // [R67] dev-only resend shortcut (present ONLY outside production): swaps
  // the dialog body for the AuthModal dev-panel look instead of closing
  const [devUrl, setDevUrl] = useState<string | null>(null);

  // [R48-c] this AlertDialog is controlled and never renders an
  // AlertDialogTrigger, so Radix's default close-focus path (preventDefault +
  // triggerRef.focus()) is a no-op here and Escape/cancel strands keyboard
  // users on <body>. Capture the opener while the dialog opens (layout effect:
  // it runs before Radix's passive mount-focus steals activeElement) and
  // refocus it on close if it still exists. The iso pattern keeps SSR clean
  // (useLayoutEffect warns when server-rendered).
  const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
  const openerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!open) return;
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);

  // quiet pill only: guests, non-ACTIVE accounts and verified users see nothing
  if (!user || user.status !== "ACTIVE" || user.emailVerifiedAt) return null;

  const sendLink = async () => {
    setSending(true);
    try {
      const res = await post<{ verificationSent: boolean; devVerifyUrl?: string }>(
        "/api/auth/verify-email/resend",
        {}
      );
      if (res.devVerifyUrl) {
        // dev: no email server is wired, so the "sent" toast would be a lie —
        // swap the dialog body to the shortcut panel instead (AuthModal look)
        setDevUrl(res.devVerifyUrl);
      } else {
        toast.success("Verification link sent");
        setOpen(false);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't send the verification link");
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setDevUrl(null);
          setOpen(true);
        }}
        aria-label="Verify email"
        className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <Mail size={14} aria-hidden /> <span className="hidden sm:inline">Verify email</span>
      </button>

      <AlertDialog
        open={open}
        onOpenChange={(o) => {
          // busy-guard: the in-flight resend must not be dismissed mid-POST
          if (!sending) setOpen(o);
        }}
      >
        <AlertDialogContent
          className="rounded-3xl sm:max-w-md"
          // [R48-c] replace Radix's no-trigger no-op (focus lands on <body>)
          // with the captured opener — the pill above
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const opener = openerRef.current;
            if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display">Verify your email</AlertDialogTitle>
            <AlertDialogDescription>
              {devUrl
                ? "The link can't be emailed in this environment — use the shortcut below."
                : `We'll send a fresh verification link to ${user.email}. Links work once and expire in 24 hours.`}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {devUrl && (
            <div className="rounded-xl border border-dashed border-primary/40 bg-accent/50 p-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                Dev environment — no email server wired
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                The link can&apos;t be emailed here, so verify with it below. This shortcut
                exists only outside production and performs the same full-page /?verify= trip
                the emailed link performs.
              </p>
              <Button
                type="button"
                variant="flame"
                className="mt-2.5 h-11 w-full rounded-full"
                onClick={() => window.location.assign(devUrl)}
              >
                <Mail size={15} className="me-1.5" aria-hidden />
                Verify email now
              </Button>
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full" disabled={sending}>
              {devUrl ? "Close" : "Cancel"}
            </AlertDialogCancel>
            {!devUrl && (
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  void sendLink();
                }}
                disabled={sending}
                className="rounded-full font-bold"
              >
                {sending ? (
                  <>
                    <Spinner size={15} className="me-2" /> Sending…
                  </>
                ) : (
                  "Send link"
                )}
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
