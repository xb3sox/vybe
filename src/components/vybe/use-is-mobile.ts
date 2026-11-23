"use client";

import * as React from "react";

// [R60-D] checkout mobile-sheet gate: the booking Dialog is sm:max-w-lg
// (Tailwind sm = 640px — this app defines no custom --breakpoint-* override in
// globals.css, so the stock scale applies), so the bottom Sheet takes over
// strictly BELOW sm: `max-width: 639px` mirrors Tailwind's <sm range exactly.
// SSR-safe default false (the server render + first client render both show
// the Dialog shell, so hydration matches); the listener corrects after mount.
// Checkout only ever opens from a user gesture, long after hydration, so no
// visible shell flip can occur on first paint.
// NOTE [RV-N2]: distinct from src/hooks/use-mobile.ts (the shadcn hook, 768px
// md boundary) — this gate is strictly <sm for the booking Dialog/Sheet
// split. Do not swap the imports between the two.
const MOBILE_BREAKPOINT = 640;

export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState(false);

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
    const onChange = () => setIsMobile(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  return isMobile;
}
