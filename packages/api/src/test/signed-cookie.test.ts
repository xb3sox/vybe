import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { verifiedCookie } from "../lib/signed-cookie";

const SECRET = "test-only-secret-test-only-secret";
const sign = (value: string, secret = SECRET) =>
  encodeURIComponent(
    `${value}.${createHmac("sha256", secret).update(value).digest("base64")}`,
  );
const headers = (cookie: string) => new Headers({ cookie });

describe("verifiedCookie", () => {
  it("returns the value of a correctly signed Better Auth cookie", () => {
    expect(
      verifiedCookie(
        headers(`vybe.session_token=${sign("tok123")}`),
        "session_token",
        SECRET,
      ),
    ).toBe("tok123");
    expect(
      verifiedCookie(
        headers(`a=b; __Secure-vybe.session_token=${sign("tok456")}`),
        "session_token",
        SECRET,
      ),
    ).toBe("tok456");
  });

  it("rejects forged, re-signed and look-alike cookies", () => {
    expect(
      verifiedCookie(
        headers("vybe.session_token=forged.c2ln"),
        "session_token",
        SECRET,
      ),
    ).toBeNull();
    expect(
      verifiedCookie(
        headers(`vybe.session_token=${sign("tok", "another-secret")}`),
        "session_token",
        SECRET,
      ),
    ).toBeNull();
    expect(
      verifiedCookie(
        headers(`evil-vybe.session_token=${sign("tok")}`),
        "session_token",
        SECRET,
      ),
    ).toBeNull();
    expect(verifiedCookie(headers(""), "session_token", SECRET)).toBeNull();
  });
});
