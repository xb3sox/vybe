import { toLocalDay } from "./dates";

import type { SlotDto } from "@workspace/api/lib/experiences";

interface SelectionInput {
  readonly slots: SlotDto[];
  readonly timezone: string;
  readonly minGuests: number;
  /** Day the guest tapped, if any (YYYY-MM-DD in the listing timezone). */
  readonly pickedDay: string | null;
  /** Session the guest tapped, if any. */
  readonly pickedSlotId: string | null;
  /** Session from an invite link (#81), if any. */
  readonly invitedSlotId?: string;
}

/**
 * - `selected`: the invited session is the one picked.
 * - `unavailable`: the invite points at a session that is gone or full.
 * Both hide once the guest picks another day or time (#131).
 */
export type InviteState = "selected" | "unavailable" | null;

/**
 * Which day and session the booking panel shows. The guest's own taps win;
 * then an invited session (if it can still be booked); then the first open one.
 */
export const resolveSelection = ({
  slots,
  timezone,
  minGuests,
  pickedDay,
  pickedSlotId,
  invitedSlotId,
}: SelectionInput) => {
  const canBook = (slot: SlotDto) => slot.seatsLeft >= minGuests;
  const dayOf = (slot: SlotDto) => toLocalDay(slot.startsAt, timezone);
  const days = [...new Set(slots.map(dayOf))];
  const invited = invitedSlotId
    ? slots.find((item) => item.id === invitedSlotId)
    : undefined;
  const invitedOpen = invited && canBook(invited) ? invited : undefined;
  const firstOpen = slots.find(canBook);
  const fallback = invitedOpen ?? firstOpen;

  const day =
    pickedDay && days.includes(pickedDay)
      ? pickedDay
      : fallback
        ? dayOf(fallback)
        : days[0];
  const daySlots = slots.filter((item) => dayOf(item) === day);
  const preferredId = pickedSlotId ?? invitedOpen?.id;
  const slot =
    daySlots.find((item) => item.id === preferredId && canBook(item)) ??
    daySlots.find(canBook);

  /* Any own pick hides the note unless it lands on the invited session (#131). */
  const hasPicked = pickedDay !== null || pickedSlotId !== null;
  const inviteState = (): InviteState => {
    if (!invitedSlotId) return null;
    if (!invitedOpen) return hasPicked ? null : "unavailable";
    return slot?.id === invitedOpen.id ? "selected" : null;
  };
  const invite = inviteState();

  return { canBook, days, day, daySlots, slot, invite };
};
