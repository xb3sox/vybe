import { describe, expect, it, vi } from "vitest";

import { resolveSelection } from "../selection";

import type { SlotDto } from "@workspace/api/lib/experiences";

/* The i18n barrel pulls in React components; dates.ts needs only these. */
vi.mock("@workspace/i18n", () => ({
  formatNumber: String,
  getDateTimeFormat: (locale: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, options),
}));

const slot = (id: string, startsAt: string, seatsLeft = 5): SlotDto => ({
  id,
  startsAt,
  endsAt: startsAt,
  seatsLeft,
  priceHalalas: null,
});

/* Times in UTC; Riyadh is UTC+3. */
const slots = [
  slot("a", "2026-12-10T15:00:00Z"),
  slot("b", "2026-12-12T15:00:00Z"),
  slot("c", "2026-12-12T18:00:00Z"),
  slot("full", "2026-12-14T15:00:00Z", 0),
];
const base = {
  slots,
  timezone: "Asia/Riyadh",
  minGuests: 1,
  pickedDay: null,
  pickedSlotId: null,
};

describe("resolveSelection: invite link preselects the slot (#81)", () => {
  it("without an invite, picks the first open session", () => {
    const result = resolveSelection(base);

    expect(result.day).toBe("2026-12-10");
    expect(result.slot?.id).toBe("a");
    expect(result.invite).toBeNull();
  });

  it("opens on the invited session's day and time", () => {
    const result = resolveSelection({ ...base, invitedSlotId: "c" });

    expect(result.day).toBe("2026-12-12");
    expect(result.slot?.id).toBe("c");
    expect(result.invite).toBe("selected");
  });

  it("lets the guest's own pick win over the invite", () => {
    const result = resolveSelection({
      ...base,
      invitedSlotId: "c",
      pickedDay: "2026-12-10",
    });

    expect(result.slot?.id).toBe("a");
    expect(result.invite).toBeNull();

    const sameDay = resolveSelection({
      ...base,
      invitedSlotId: "c",
      pickedSlotId: "b",
    });
    expect(sameDay.slot?.id).toBe("b");
    expect(sameDay.invite).toBeNull();
  });

  it.each([
    ["is full", "full"],
    ["no longer exists", "gone"],
  ])(
    "falls back to the first open session when the invited one %s",
    (_, id) => {
      const result = resolveSelection({ ...base, invitedSlotId: id });

      expect(result.slot?.id).toBe("a");
      expect(result.invite).toBe("unavailable");
    },
  );

  it.each([
    ["another day", { pickedDay: "2026-12-12" }],
    ["another time", { pickedSlotId: "a" }],
  ])(
    "clears the unavailable note once the guest picks %s (#131)",
    (_, pick) => {
      const result = resolveSelection({
        ...base,
        invitedSlotId: "full",
        ...pick,
      });

      expect(result.invite).toBeNull();
    },
  );

  it("clears the selected note once the guest picks another session (#131)", () => {
    const invited = resolveSelection({ ...base, invitedSlotId: "c" });
    expect(invited.invite).toBe("selected");

    const otherDay = resolveSelection({
      ...base,
      invitedSlotId: "c",
      pickedDay: "2026-12-10",
    });
    expect(otherDay.invite).toBeNull();

    const otherTime = resolveSelection({
      ...base,
      invitedSlotId: "c",
      pickedDay: "2026-12-12",
      pickedSlotId: "b",
    });
    expect(otherTime.invite).toBeNull();
  });

  it("treats a session without enough seats for the group minimum as full", () => {
    const result = resolveSelection({
      ...base,
      slots: [
        slot("a", "2026-12-10T15:00:00Z"),
        slot("small", "2026-12-12T15:00:00Z", 1),
      ],
      minGuests: 2,
      invitedSlotId: "small",
    });

    expect(result.slot?.id).toBe("a");
    expect(result.invite).toBe("unavailable");
  });
});
