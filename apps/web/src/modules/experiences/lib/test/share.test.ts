import { describe, expect, it } from "vitest";

import { inviteUrl, readInvitedSlot, whatsAppShareUrl } from "../share";

describe("whatsAppShareUrl (#81)", () => {
  it("puts the localized text and the canonical URL in one encoded message", () => {
    const link = whatsAppShareUrl(
      "سأحضر عشاء تحت النجوم على Vybe. انضم لي:",
      "https://vybe.sa/experiences/dinner-under-the-stars?x=1&y=2",
    );
    const parsed = new URL(link);

    expect(parsed.origin).toBe("https://wa.me");
    expect(parsed.pathname).toBe("/");
    expect([...parsed.searchParams.keys()]).toEqual(["text"]);
    expect(parsed.searchParams.get("text")).toBe(
      "سأحضر عشاء تحت النجوم على Vybe. انضم لي: https://vybe.sa/experiences/dinner-under-the-stars?x=1&y=2",
    );
  });
});

describe("inviteUrl (#81)", () => {
  it("adds only the session id to the public listing URL", () => {
    const link = inviteUrl(
      "https://vybe.sa/en/experiences/dinner-under-the-stars",
      "slot_123",
    );
    const parsed = new URL(link);

    expect(parsed.pathname).toBe("/en/experiences/dinner-under-the-stars");
    expect([...parsed.searchParams.entries()]).toEqual([["slot", "slot_123"]]);
  });

  it("survives the WhatsApp message round trip", () => {
    const link = inviteUrl("https://vybe.sa/experiences/x", "abc-1");
    const text = new URL(whatsAppShareUrl("Join me:", link)).searchParams.get(
      "text",
    );

    expect(text).toBe("Join me: https://vybe.sa/experiences/x?slot=abc-1");
  });
});

describe("readInvitedSlot (#81)", () => {
  it.each([
    ["abc-1", "abc-1"],
    [["first", "second"], "first"],
    ["  padded  ", "padded"],
    [undefined, undefined],
    ["", undefined],
    ["<script>", undefined],
    ["x".repeat(65), undefined],
  ])("reads %j as %j", (input, expected) => {
    expect(readInvitedSlot(input)).toBe(expected);
  });
});
