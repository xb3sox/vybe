import { describe, expect, it } from "vitest";

import { whatsAppShareUrl } from "../share";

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
