// Single source of truth for the avatar palette — shared by the register route (BE) and the avatar UI (FE, re-exported via bits.tsx).
export const AVATAR_COLORS: readonly string[] = [
  "#FF5A30",
  "#E53417",
  "#F59E0B",
  "#2FA97D",
  "#B45ADF",
  "#E84AA0",
  "#8A6BE0",
  "#7A6252",
] as const;

// [R36/QA3-4] readable initials on every stop: fixed white text failed AA on
// 6/8 palette stops, fixed ink fails on the dark stops. Pick the ink per stop
// luminance (WCAG relative luminance, threshold 0.2). Verified against the
// palette: the six mid/light stops (FF5A30/F59E0B/2FA97D/B45ADF/E84AA0/8A6BE0)
// land on ink at 4.58-8.51:1; the two dark stops (E53417 at 4.34:1 — the best
// either ink reaches there — and 7A6252 at ~5.5:1 (3.4:1 vs the dark page, 4.6:1 vs the light page)) land on white.
export function avatarInk(bgHex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(bgHex.trim());
  if (!m) return "#ffffff";
  const n = parseInt(m[1], 16);
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const l =
    0.2126 * lin((n >> 16) & 255) +
    0.7152 * lin((n >> 8) & 255) +
    0.0722 * lin(n & 255);
  return l >= 0.2 ? "#191411" : "#ffffff";
}
