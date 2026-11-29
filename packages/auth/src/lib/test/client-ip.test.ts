import { describe, expect, it, vi } from "vitest";

vi.mock("../../env", () => ({ env: {} }));

const { getClientIp, normalizeIp, trustedIpHeader } =
  await import("../client-ip");

const headers = (init: Record<string, string>) => new Headers(init);

describe("trusted client IP", () => {
  it("trusts no header unless TRUST_PROXY names one", () => {
    const spoofed = headers({
      "x-forwarded-for": "1.2.3.4",
      "x-real-ip": "1.2.3.4",
      "cf-connecting-ip": "1.2.3.4",
    });

    expect(getClientIp(spoofed, undefined)).toBeNull();
    expect(getClientIp(spoofed, "")).toBeNull();
    expect(getClientIp(spoofed, "0")).toBeNull();
    expect(trustedIpHeader("none")).toBeNull();
  });

  it("reads only the platform header it was told to trust", () => {
    const request = headers({
      "x-forwarded-for": "6.6.6.6",
      "x-real-ip": "203.0.113.7",
      "cf-connecting-ip": "198.51.100.2",
    });

    expect(getClientIp(request, "vercel")).toBe("203.0.113.7");
    expect(getClientIp(request, "cloudflare")).toBe("198.51.100.2");
  });

  it("uses the right-most X-Forwarded-For entry (the one the proxy appended)", () => {
    const request = headers({
      "x-forwarded-for": "6.6.6.6, 10.0.0.1, 203.0.113.9",
    });

    expect(getClientIp(request, "x-forwarded-for")).toBe("203.0.113.9");
  });

  it("rejects values that are not IP addresses", () => {
    expect(getClientIp(headers({ "x-real-ip": "evil" }), "vercel")).toBeNull();
    expect(
      getClientIp(headers({ "x-real-ip": "1.2.3.4; drop" }), "vercel"),
    ).toBeNull();
    expect(normalizeIp("999.1.1.1")).toBeNull();
  });

  it("normalises IPv4-mapped IPv6 and groups IPv6 by /64", () => {
    expect(normalizeIp("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(normalizeIp("2001:db8:abcd:12:1::5")).toBe("2001:db8:abcd:12::/64");
    expect(normalizeIp("2001:DB8:ABCD:0012:ffff::1")).toBe(
      "2001:db8:abcd:12::/64",
    );
    expect(normalizeIp("[2001:db8::1]")).toBe("2001:db8:0:0::/64");
  });
});
