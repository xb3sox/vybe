import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { connectAnalytics, trackEvent } from "../analytics/events";

const sink = vi.fn<(name: string, data: Record<string, unknown>) => void>();
let disconnect: (() => void) | undefined;

const setCookie = (cookie: string) => vi.stubGlobal("document", { cookie });
const optIn = () => setCookie("theme=dark; vybe_consent=analytics");

beforeEach(() => {
  sink.mockClear();
});

afterEach(() => {
  disconnect?.();
  disconnect = undefined;
  vi.unstubAllGlobals();
});

describe("analytics events (#48)", () => {
  it("sends nothing before the visitor opts in", () => {
    disconnect = connectAnalytics(sink);
    for (const cookie of ["", "vybe_consent=essential", "vybe_consent=bogus"]) {
      setCookie(cookie);
      trackEvent("search", { hasQuery: true, hasDate: false, results: 3 });
      trackEvent("sign_up", { method: "email" });
      trackEvent("payment_succeeded", { kind: "booking" });
    }
    expect(sink).not.toHaveBeenCalled();
  });

  it("sends nothing on the server (no document)", () => {
    disconnect = connectAnalytics(sink);
    trackEvent("listing_view", { city: "Riyadh", category: "DESERT" });
    expect(sink).not.toHaveBeenCalled();
  });

  it("sends the event after opt-in, with only the typed fields", () => {
    disconnect = connectAnalytics(sink);
    optIn();
    trackEvent("checkout_start", {
      guests: 2,
      totalHalalas: 22_400,
      currency: "SAR",
      /* A careless caller cannot leak PII through a cast. */
      ...({ email: "guest@vybe.test", name: "Guest" } as object),
    } as { guests: number; totalHalalas: number; currency: string });

    expect(sink).toHaveBeenCalledTimes(1);
    expect(sink).toHaveBeenCalledWith("checkout_start", {
      guests: 2,
      totalHalalas: 22_400,
      currency: "SAR",
    });
  });

  it("keeps a cold-load event until the consented runtime is ready", () => {
    optIn();
    trackEvent("listing_view", { city: "Riyadh", category: "DESERT" });
    expect(sink).not.toHaveBeenCalled();

    disconnect = connectAnalytics(sink);
    expect(sink).toHaveBeenCalledTimes(1);
    expect(sink).toHaveBeenCalledWith("listing_view", {
      city: "Riyadh",
      category: "DESERT",
    });
  });

  it("re-reads consent when sending: a queued event is dropped after a withdrawal", () => {
    optIn();
    trackEvent("sign_up", { method: "email" });
    setCookie("vybe_consent=essential");

    disconnect = connectAnalytics(sink);
    expect(sink).not.toHaveBeenCalled();
  });

  it("stops at once when the runtime disconnects (consent withdrawn)", () => {
    optIn();
    disconnect = connectAnalytics(sink);
    disconnect();
    disconnect = undefined;

    trackEvent("payment_failed", { kind: "booking" });
    setCookie("vybe_consent=essential");
    disconnect = connectAnalytics(sink);
    expect(sink).not.toHaveBeenCalled();
  });
});
