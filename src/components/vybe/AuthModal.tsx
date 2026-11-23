"use client";

import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Logo } from "./Brand";
import { LegalLink } from "./LegalDialogs";
import { InterestIcon, Spinner } from "./bits";
import { useVybe } from "@/lib/store";
import { post, patch } from "@/lib/api";
import { CITIES, INTEREST_OPTIONS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { ChefHat, Heart, KeyRound, Mail, Lock, Shield, User, Eye, EyeOff } from "lucide-react";

export function AuthModal() {
  // per-field selectors keep re-renders scoped to what the modal actually uses
  const authOpen = useVybe((s) => s.authOpen);
  const authMode = useVybe((s) => s.authMode);
  const authReason = useVybe((s) => s.authReason);
  const closeAuth = useVybe((s) => s.closeAuth);
  // [W1-5] password-reset flow: token handoff + the shared reset entrypoint
  const authResetToken = useVybe((s) => s.authResetToken);
  const startPasswordReset = useVybe((s) => s.startPasswordReset);
  const refreshUser = useVybe((s) => s.refreshUser);
  const refreshFavorites = useVybe((s) => s.refreshFavorites);
  const consumePendingAction = useVybe((s) => s.consumePendingAction);
  const navigate = useVybe((s) => s.navigate);
  const [mode, setMode] = useState<"login" | "register" | "forgot" | "reset">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // [W1-5] password-reset states: the single-use token (arriving from the
  // /?reset= deep link or the dev-only shortcut) and the forgot-step's
  // post-request confirmation panel
  const [resetToken, setResetToken] = useState("");
  const [forgotDone, setForgotDone] = useState<{ devToken?: string } | null>(null);
  const [city, setCity] = useState<string>("Dubai");
  const [interests, setInterests] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  // register-step consent gate (B1): registration cannot submit until agreed
  const [agreeTerms, setAgreeTerms] = useState(false);
  // one-time welcome moment after a successful registration (B1): shown once
  // per browser, tracked by the localStorage flag below. R29: the welcome
  // step IS the personalization step now (interests + city moved out of the
  // register form — signup asks for credentials only, personalization comes
  // after the account exists, Airbnb-style progressive disclosure).
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  // [R48-c] this Dialog is controlled from the store and never renders a
  // DialogTrigger, so Radix's default close-focus path (preventDefault +
  // triggerRef.focus()) is a no-op here and Escape/cancel strands keyboard
  // users on <body>. Capture the opener while the modal opens (layout effect:
  // it runs before Radix's passive mount-focus steals activeElement) and
  // refocus it on close if it still exists (a login can unmount the opener,
  // e.g. the navbar sign-in button). preventScroll: restoring focus must never
  // fight the modal-close or post-login navigation scroll — that would
  // reintroduce the very background jump this round fixes. The iso pattern
  // keeps SSR clean (useLayoutEffect warns when server-rendered).
  const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
  const openerRef = useRef<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (!authOpen) return;
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [authOpen]);

  useEffect(() => {
    if (authOpen) {
      setMode(authMode);
      setError(null);
      setAgreeTerms(false);
      setWelcomeOpen(false);
      setForgotDone(null);
      // a deep-link / dev-shortcut reset arrives with the token in the store
      if (authMode === "reset" && authResetToken) setResetToken(authResetToken);
    }
  }, [authOpen, authMode, authResetToken]);

  // [R26 review W7] every mode transition re-renders the form: move focus
  // with it so keyboard/AT users land in the first field of the step they
  // chose instead of being dropped outside the form
  const switchMode = (m: "login" | "register" | "forgot" | "reset") => {
    setMode(m);
    setError(null);
    setForgotDone(null);
    requestAnimationFrame(() => {
      // [R45-A2] register's first field is the name input — focus it, not the
      // email input living two fields down
      document.getElementById(
        m === "register" ? "auth-name" : m === "reset" ? "auth-password" : "auth-email"
      )?.focus();
    });
  };

  const toggleInterest = (tag: string) => {
    // cap at 8: silently ignore the tap, but tell the user why
    if (!interests.includes(tag) && interests.length >= 8) {
      toast("You can pick up to 8 interests");
      return;
    }
    setInterests((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      // [W1-5] step 1 — email capture: the API answers the same generic line
      // whether or not the account exists; outside production it also returns
      // the token so the flow stays completable without an email server
      if (mode === "forgot") {
        const res = await post<{ message: string; devResetToken?: string }>(
          "/api/auth/forgot-password",
          { email }
        );
        setForgotDone({ devToken: res.devResetToken });
        return;
      }
      // [W1-5] step 2 — consume the single-use token and rotate the password.
      // A 4xx (invalid / used / expired) lands in the shared error panel, which
      // offers the "request a new link" exit for this exact mode.
      if (mode === "reset") {
        await post("/api/auth/reset-password", { token: resetToken, password });
        setPassword("");
        setResetToken("");
        setMode("login");
        toast.success("Password updated — sign in with your new password");
        // [R26 review W7] land the user in the login form's first field
        requestAnimationFrame(() => document.getElementById("auth-email")?.focus());
        return;
      }
      if (mode === "login") {
        await post("/api/auth/login", { email, password });
        await refreshUser();
        await refreshFavorites(); // sync the wishlist with this account's saved items
        toast.success("Welcome back");
      } else {
        // R29: credentials-only payload — city/interests move to the welcome
        // step (both are optional in the register API, defaults apply). The
        // register-time "I want to host too" toggle is gone: aspiring hosts
        // use the Become-a-host flow (hero link, host band, menus), the
        // standard marketplace pattern.
        await post("/api/auth/register", { name, email, password });
        await refreshUser();
        await refreshFavorites();
        toast.success("Welcome to VYBE, let's find your vibe");
        // One-time welcome moment (B1): shown after the first successful
        // registration on this browser, then remembered and skipped forever.
        // Existing users signing in never see it (login branch above).
        let showWelcome = true;
        try {
          showWelcome = !window.localStorage.getItem("vybe:welcomed:1");
          if (showWelcome) window.localStorage.setItem("vybe:welcomed:1", "1");
        } catch { /* storage unavailable: showing it is the safe default */ }
        if (showWelcome) {
          setName(""); setEmail(""); setPassword("");
          setAgreeTerms(false);
          setWelcomeOpen(true);
          return; // the welcome step's buttons own the close + navigation
        }
      }
      // replay the gated action that opened this modal (J1-2) before close,
      // inside its own try/catch (consumePendingAction) so it can't break login
      consumePendingAction();
      closeAuth();
      setName(""); setEmail(""); setPassword("");
      setInterests([]); setCity("Dubai");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (kind: "guest" | "host" | "admin") => {
    const creds = {
      guest: ["demo@vybe.io", "Demo123!"],
      host: ["maya@vybe.io", "Host123!"],
      admin: ["admin@vybe.io", "Admin123!"],
    }[kind];
    setEmail(creds[0]);
    setPassword(creds[1]);
    setMode("login");
  };

  // welcome-step exits: navigate first, then tear the modal down.
  // R29: "Find tonight's picks" persists city + interests via PATCH
  // /api/profile before navigating; a save failure degrades to a toast —
  // interests are optional data, so the signup flow never dead-ends on it.
  // (Both exits land on discover; the old "profile" target died with the
  // removed Complete-profile button.)
  const finishWelcome = async (save = false) => {
    if (save) {
      setSavingProfile(true);
      try {
        await patch("/api/profile", { city, interests });
        await refreshUser();
      } catch {
        toast.error("Couldn't save your interests — you can set them later in your profile.");
      } finally {
        setSavingProfile(false);
      }
    }
    // [R30-6] consumePendingAction() already performs the gated navigation the
    // user asked for pre-signup (e.g. the tab-bar's "sign in to see your
    // bookings" → trips); the forced discover navigate here would clobber it.
    // Only fall back to discover when no pending action existed.
    const replayed = consumePendingAction();
    if (!replayed) navigate({ name: "discover" });
    setWelcomeOpen(false);
    closeAuth();
  };

  return (
    <Dialog
      open={authOpen}
      onOpenChange={(o) => {
        if (o) return;
        setWelcomeOpen(false);
        closeAuth();
      }}
    >
      <DialogContent
        onCloseAutoFocus={(e) => {
          // [R48-c] replace Radix's no-trigger no-op (focus lands on <body>)
          // with the captured opener; composeEventHandlers skips Radix's own
          // handler once we preventDefault
          e.preventDefault();
          const opener = openerRef.current;
          if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
        }}
        className="max-h-[92dvh] overflow-y-auto vybe-scroll rounded-3xl p-0 sm:max-w-md"
      >
        <div className="relative">
          {/* R29: compact card-surface header — the old full-height flame band
              pushed the form below the fold on the register step and forced a
              low-contrast translucent close button (bg-white/20 on orange).
              Brand stays via the logo chip; the flame accent lives in the CTA. */}
          <div className="border-b border-border px-6 pb-4 pt-5">
            <div className="flex items-center gap-2.5">
              <span className="rounded-xl bg-flame-gradient p-1.5 text-white">
                <Logo size="sm" />
              </span>
              <DialogHeader className="space-y-0 text-start">
                <DialogTitle className="font-display text-xl font-bold">
                  {welcomeOpen && mode === "register"
                    ? "You're in."
                    : mode === "login"
                      ? "Welcome back"
                      : mode === "forgot"
                        ? forgotDone ? "Check your inbox" : "Reset your password"
                        : mode === "reset"
                          ? "Set a new password"
                          : "Join VYBE"}
                </DialogTitle>
              </DialogHeader>
            </div>
            <DialogDescription className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {welcomeOpen && mode === "register" ? (
                "Pick a few interests and we'll tailor your picks — change them anytime."
              ) : mode === "login" ? (
                authReason || "Sign in to book experiences and meet people."
              ) : mode === "forgot" ? (
                forgotDone
                  ? "The link works once and expires in 30 minutes."
                  : "Enter your account's email — we'll send a reset link that expires in 30 minutes."
              ) : mode === "reset" ? (
                "Pick a new password. This link works once — after this, sign in with the new password."
              ) : (
                "One account for bookings, wishlists and communities."
              )}
            </DialogDescription>
          </div>

          {welcomeOpen && mode === "register" ? (
            /* R29: the welcome step IS the personalization step — interests
                + city moved here from the register form, so signup asks for
                credentials only and this screen stays skippable in one tap. */
            <div className="space-y-5 px-6 pb-6 pt-5">
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5">
                  <Heart size={14} className="text-primary" /> Your interests
                  <span className="ms-auto text-xs font-normal text-muted-foreground">{interests.length}/8</span>
                </Label>
                <div className="flex flex-wrap gap-1.5">
                  {INTEREST_OPTIONS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleInterest(tag)}
                      className={cn(
                        /* [R36/QA3-6] 28px-tall chips can't grow to 44 without
                           visibly inflating the wrap row, so a ::before hit area
                           supplies the vertical 44px target (bits.tsx pattern) */
                        "relative rounded-full border px-2.5 py-1.5 text-xs font-semibold transition before:absolute before:-inset-y-2 before:rounded-full before:content-['']",
                        interests.includes(tag)
                          ? "border-primary bg-accent text-accent-foreground"
                          : "border-input bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground"
                      )}
                      aria-pressed={interests.includes(tag)}
                    >
                      <InterestIcon tag={tag} size={13} aria-hidden /> {tag}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="auth-city">Home city</Label>
                <Select value={city} onValueChange={setCity}>
                  <SelectTrigger id="auth-city" className="h-11 rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CITIES.map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <Button
                type="button"
                variant="flame"
                disabled={savingProfile}
                className="h-12 w-full rounded-full text-base"
                onClick={() => void finishWelcome(true)}
              >
                {savingProfile ? (
                  <>
                    <Spinner size={16} className="me-2" /> Saving…
                  </>
                ) : (
                  "Find tonight's picks"
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={savingProfile}
                className="h-12 w-full rounded-full text-base"
                onClick={() => void finishWelcome()}
              >
                Skip for now
              </Button>
            </div>
          ) : mode === "forgot" && forgotDone ? (
            /* [W1-5] forgot-step confirmation: the API's generic line is echoed
               back verbatim; the dev-only token (present ONLY outside production)
               keeps the flow completable without an email server */
            <div className="space-y-4 px-6 py-5" role="status">
              <div className="rounded-2xl border border-border bg-muted/40 p-4">
                <p className="text-sm font-bold">Check your inbox</p>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  If an account exists for {email || "that email"}, a reset link is on its
                  way. It expires in 30 minutes and works once.
                </p>
              </div>
              {forgotDone.devToken && (
                <div className="rounded-xl border border-dashed border-primary/40 bg-accent/50 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                    Dev environment — no email server wired
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    The link can&apos;t be emailed here, so continue with it below. This
                    shortcut exists only outside production.
                  </p>
                  <Button
                    type="button"
                    variant="flame"
                    className="mt-2.5 h-11 w-full rounded-full"
                    autoFocus={!!forgotDone.devToken}
                    onClick={() => {
                      startPasswordReset(forgotDone.devToken!);
                      // focus lands in the new step's first field after the
                      // store-driven re-render (double rAF: commit + paint)
                      requestAnimationFrame(() =>
                        requestAnimationFrame(() =>
                          document.getElementById("auth-password")?.focus()
                        )
                      );
                    }}
                  >
                    <KeyRound size={15} className="me-1.5" aria-hidden />
                    Continue to set a new password
                  </Button>
                </div>
              )}
              <Button
                type="button"
                variant="outline"
                className="h-11 w-full rounded-full"
                autoFocus={!forgotDone.devToken}
                onClick={() => switchMode("login")}
              >
                Back to sign in
              </Button>
            </div>
          ) : (
          <form onSubmit={submit} className="space-y-4 px-6 py-5">
            {mode === "register" && (
              <div className="space-y-1.5">
                <Label htmlFor="auth-name">Your name</Label>
                <div className="relative">
                  <User size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="auth-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Rivera"
                    required
                    minLength={2}
                    className="h-11 rounded-xl ps-9"
                    aria-invalid={error && /name/i.test(error) ? true : undefined}
                    aria-describedby={error ? "auth-error" : undefined}
                  />
                </div>
              </div>
            )}

            {/* [W1-5] email capture serves login, register AND the forgot
                step — the reset step (token already in hand) skips it */}
            {mode !== "reset" && (
            <div className="space-y-1.5">
              <Label htmlFor="auth-email">Email</Label>
              <div className="relative">
                <Mail size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  className="h-11 rounded-xl ps-9"
                  autoComplete="email"
                  aria-invalid={error && /email/i.test(error) ? true : undefined}
                  aria-describedby={error ? "auth-error" : undefined}
                />
              </div>
            </div>
            )}

            {/* [W1-5] password: login (current) vs register/reset (new).
                The forgot step never shows it — it only captures the email. */}
            {mode !== "forgot" && (
            <div className="space-y-1.5">
              <Label htmlFor="auth-password">{mode === "reset" ? "New password" : "Password"}</Label>
              <div className="relative">
                <Lock size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === "register" || mode === "reset" ? "At least 8 characters" : "•••••••"}
                  required
                  minLength={mode === "register" || mode === "reset" ? 8 : 1}
                  className="h-11 rounded-xl ps-9 pe-10"
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  aria-invalid={error && /password/i.test(error) ? true : undefined}
                  aria-describedby={error ? "auth-error" : undefined}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute end-2.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground before:absolute before:-inset-1.5 before:rounded-full before:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
            )}

            {/* [W1-5] the forgot-password entry — 44px touch target */}
            {mode === "login" && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => switchMode("forgot")}
                  className="-me-3 inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-bold text-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <KeyRound size={14} aria-hidden /> Forgot password?
                </button>
              </div>
            )}

            {mode === "register" && (
              <div className="space-y-1.5">
                <div className="flex items-start gap-2.5">
                  <Checkbox
                    id="auth-terms"
                    checked={agreeTerms}
                    onCheckedChange={(v) => setAgreeTerms(v === true)}
                    aria-label="I agree to the Terms and Privacy Policy"
                    className="mt-0.5"
                  />
                  <label htmlFor="auth-terms" className="cursor-pointer text-sm leading-snug">
                    I agree to the{" "}
                    <LegalLink doc="terms">Terms</LegalLink> and{" "}
                    <LegalLink doc="privacy">Privacy Policy</LegalLink>
                  </label>
                </div>
              </div>
            )}

            {error && (
              <p id="auth-error" className="rounded-xl bg-destructive/10 px-3.5 py-2.5 text-sm font-medium text-destructive-strong" role="alert">
                {error}
              </p>
            )}

            {/* [W1-5] reset-step escape: an invalid/used/expired token should
                not dead-end the user in this form — hand them back to step 1 */}
            {mode === "reset" && error && (
              <button
                type="button"
                onClick={() => switchMode("forgot")}
                className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full border border-input px-3 text-sm font-bold transition hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <KeyRound size={14} aria-hidden /> Request a new reset link
              </button>
            )}

            <Button
              type="submit"
              disabled={loading || (mode === "register" && !agreeTerms)}
              aria-disabled={mode === "register" && !agreeTerms ? true : undefined}
              variant="flame"
              className="h-12 w-full rounded-full text-base"
            >
              {loading ? (
                <>
                  <Spinner size={16} className="me-2" /> One sec…
                </>
              ) : mode === "login" ? (
                "Sign in"
              ) : mode === "register" ? (
                "Create account"
              ) : mode === "forgot" ? (
                "Send reset link"
              ) : (
                "Update password"
              )}
            </Button>

            <div className="text-center text-sm text-muted-foreground">
              {mode === "login" ? (
                <>
                  New to VYBE?{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("register")}
                    className="font-bold text-link hover:underline"
                  >
                    Create an account
                  </button>
                </>
              ) : mode === "register" ? (
                <>
                  Already vibing?{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    className="font-bold text-link hover:underline"
                  >
                    Sign in
                  </button>
                </>
              ) : (
                /* [W1-5] forgot (pre-send) and reset both keep this exit */
                <button
                  type="button"
                  onClick={() => switchMode("login")}
                  className="inline-flex min-h-11 items-center px-3 font-bold text-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Back to sign in
                </button>
              )}
            </div>

            {/* [R45-A7] the register step carries the explicit checkbox consent;
                this quiet notice is the login-only summary — both rendering made
                the same two documents appear four times on one screen */}
            {mode === "login" && (
              <p className="text-center text-xs text-muted-foreground">
                By continuing you agree to our{" "}
                <LegalLink doc="terms">Terms</LegalLink> and{" "}
                <LegalLink doc="privacy">Privacy Policy</LegalLink>.
              </p>
            )}

            {mode === "login" && process.env.NODE_ENV !== "production" && (
              <div className="rounded-xl border border-dashed border-primary/40 bg-accent/50 p-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Demo accounts, one tap</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => fillDemo("guest")} className="rounded-full bg-card px-3 py-1.5 text-xs font-semibold transition">
                    <User size={13} className="inline align-[-2px]" aria-hidden /> Guest
                  </button>
                  <button type="button" onClick={() => fillDemo("host")} className="rounded-full bg-card px-3 py-1.5 text-xs font-semibold transition">
                    <ChefHat size={13} className="inline align-[-2px]" aria-hidden /> Host
                  </button>
                  <button type="button" onClick={() => fillDemo("admin")} className="rounded-full bg-card px-3 py-1.5 text-xs font-semibold transition">
                    <Shield size={13} className="inline align-[-2px]" aria-hidden /> Admin
                  </button>
                </div>
              </div>
            )}
          </form>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
