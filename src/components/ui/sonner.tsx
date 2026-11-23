"use client"

import { useTheme } from "next-themes"
import { Toaster as Sonner, ToasterProps } from "sonner"

/**
 * [VYBE toast system — task 3-b] ONE global Toaster, mounted once in
 * src/app/layout.tsx. All call sites import { toast } from "sonner" directly.
 *
 * UX contract (do not break):
 * - Position: bottom-right on desktop. Under sonner's built-in ≤600px media
 *   query toasts stretch edge-to-edge with our side margins (bottom-center on
 *   small screens), so the stack can never overlap the sticky top navbar.
 * - Safe area: bottom/right offsets add env(safe-area-inset-*) so toasts clear
 *   the iOS home indicator and rounded corners.
 * - Close strategy (picked deliberately): every toast shows an explicit close
 *   button in the standard spot — right edge, vertically centered — via the
 *   `closeButton` class below (sonner defaults it to the top-left corner).
 *   sonner's native swipe-to-dismiss and the 4s auto-dismiss remain as
 *   secondary affordances.
 * - Duration: 4s for all toasts. sonner resolves duration per-call from
 *   toastOptions only — there is no per-variant knob at the Toaster level, so
 *   errors keep 4s too. If errors ever need to linger, call sites can opt in
 *   with toast.error(msg, { duration: 6000 }).
 * - Theming: surfaces/text/border come from design tokens via the --normal-*
 *   custom properties below (popover tokens); type icons are tinted with token
 *   colors through per-type classNames (sonner icons are fill="currentColor").
 * - a11y: sonner's polite aria-live region is untouched and toasts never steal
 *   focus; the close button is the only focusable element inside a toast.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      position="bottom-right"
      visibleToasts={3}
      duration={4000}
      closeButton
      offset={{
        bottom: "calc(env(safe-area-inset-bottom, 0px) + 16px)",
        right: "calc(env(safe-area-inset-right, 0px) + 16px)",
      }}
      mobileOffset={{
        // 56px clears the fixed MobileTabBar (and keeps toasts readable above
        // it on the experience view's stacked booking bar); this wrapper is
        // project-customized (see toastOptions) so the offset is tuned here.
        bottom: "calc(env(safe-area-inset-bottom, 0px) + 56px + 16px)",
        left: "16px",
        right: "16px",
      }}
      toastOptions={{
        classNames: {
          // Trailing ! (Tailwind 4 important) is required: sonner injects its
          // stylesheet at runtime with attribute selectors that out-specify
          // plain utilities.
          toast: "rounded-lg! shadow-lg! text-sm!",
          closeButton:
            "absolute! right-2! left-auto! top-1/2! transform-none! -translate-y-1/2! size-6! bg-popover! border-border! text-muted-foreground! hover:bg-muted! hover:text-foreground!",
          // Icon tints — the icon svg uses fill="currentColor", so coloring the
          // [data-icon] wrapper tints the glyph without recoloring the text.
          // [R25] success/info tints use the token system: emerald-* was the
          // only non-token color in the app, and text-primary failed AA in
          // light mode.
          success: "[&_[data-icon]]:text-success-strong dark:[&_[data-icon]]:text-success",
          error: "[&_[data-icon]]:text-destructive",
          // [R36/QA3-8] warning icon: text-warning (#f59e0b) is 2.15:1 on the
          // light toast — the strong variant restores the graphic-contrast floor.
          warning: "[&_[data-icon]]:text-warning-strong",
          info: "[&_[data-icon]]:text-flame-deep dark:[&_[data-icon]]:text-flame",
        },
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
