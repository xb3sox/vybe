import { test } from "@playwright/test";

import { e2eUser } from "../constants";
import { DashboardPage } from "../pages/dashboard.page";
import { LoginPage } from "../pages/login.page";

test.describe.configure({ mode: "serial" });

/*
 * Vybe signs in with a password only (NEXT_PUBLIC_AUTH_MAGIC_LINK / _EMAIL_OTP are "false");
 * the API refuses the magic-link and email-OTP endpoints (security-disabled-sign-in integration test).
 */
test.describe("sign in", () => {
  test("login page offers no magic-link or email-OTP option", async ({
    page,
  }) => {
    const login = new LoginPage(page);

    await login.goto();
    await login.waitForReady();
    await login.expectPasswordOnly();
  });

  test("user can sign in with email and password", async ({ page }) => {
    const login = new LoginPage(page);
    const dashboard = new DashboardPage(page);

    await login.goto();
    await login.waitForReady();
    await login.signIn(e2eUser.email, e2eUser.password);
    await dashboard.waitForReady();
  });
});
