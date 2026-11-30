import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { pseudonymousId, trackEvent } from "../analytics/events";

const track = vi.hoisted(() =>
  vi.fn<(name: string, data?: Record<string, unknown>) => void>(),
);
vi.mock("@workspace/analytics-web", () => ({ track }));

const setCookie = (cookie: string) => vi.stubGlobal("document", { cookie });

beforeEach(() => {
  track.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("analytics events (#48)", () => {
  it("sends nothing before the visitor opts in", async () => {
    for (const cookie of ["", "vybe_consent=essential", "vybe_consent=bogus"]) {
      setCookie(cookie);
      await trackEvent("search", {
        hasQuery: true,
        hasDate: false,
        city: "Riyadh",
        category: "",
        results: 3,
      });
      await trackEvent("sign_up", { method: "email" });
      await trackEvent("payment_succeeded", { kind: "booking" });
    }
    expect(track).not.toHaveBeenCalled();
  });

  it("sends nothing on the server (no document)", async () => {
    await trackEvent("listing_view", { city: "Riyadh", category: "DESERT" });
    expect(track).not.toHaveBeenCalled();
  });

  it("sends the event after opt-in, with only the typed fields", async () => {
    setCookie("theme=dark; vybe_consent=analytics");
    await trackEvent("checkout_start", {
      guests: 2,
      totalHalalas: 22_400,
      currency: "SAR",
      /* A careless caller cannot leak PII through a cast. */
      ...({ email: "guest@vybe.test", name: "Guest" } as object),
    } as { guests: number; totalHalalas: number; currency: string });

    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("checkout_start", {
      guests: 2,
      totalHalalas: 22_400,
      currency: "SAR",
    });
  });

  it("hides user ids behind a stable one-way pseudonym", async () => {
    const id = "user_8f3k2m9q";
    const first = await pseudonymousId(id);

    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(first).not.toContain(id);
    expect(await pseudonymousId(id)).toBe(first);
    expect(await pseudonymousId("user_other")).not.toBe(first);
  });
});
