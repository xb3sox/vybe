// ---------- deterministic time formatting for user-facing text ----------
// Notification bodies render dates in UTC so every user (regardless of the
// server's local timezone) sees the same instant. Date-only format ("Sat,
// Jun 12"): the UI already renders exact local times elsewhere, so repeating
// a clock time here only conflicts with it [A4-11].

export function formatSlotTimeUTC(d: Date | string): string {
  return new Date(d).toLocaleString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

// ---------- shared slot grouping (ExperienceView + BookingModal) ----------
// Groups slots by localized day label ("Sat, Jun 12"), preserving first-seen
// order. Single source of truth: both call sites previously carried verbatim
// copies of this logic.

export function groupSlotsByDay<T extends { startAt: string }>(slots: T[]): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const s of slots) {
    const key = new Date(s.startAt).toLocaleDateString("en-US", {
      weekday: "short", month: "short", day: "numeric",
    });
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(s);
  }
  return [...map.entries()];
}
