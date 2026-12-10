import { expect, type Page } from "@playwright/test";

import { pathsConfig } from "~/config/paths";

import { installConsentBannerHandler } from "../helpers/consent";

const LOGIN_TABS = {
  password: "Password",
  magicLink: "Magic link",
  emailOtp: "OTP",
} as const;

export class LoginPage {
  constructor(private readonly page: Page) {}

  async goto() {
    await installConsentBannerHandler(this.page);
    await this.page.goto(pathsConfig.auth.login);
    await expect(this.page).toHaveURL(/\/auth\/login/);
  }

  async waitForReady() {
    await expect(
      this.page.getByRole("heading", { name: "Welcome back! 👋" }),
    ).toBeVisible();
  }

  /** Tabs exist only while several sign-in methods are on; with password alone there is nothing to pick. */
  async selectTab(tab: keyof typeof LOGIN_TABS) {
    const control = this.page.getByRole("tab", { name: LOGIN_TABS[tab] });
    if ((await control.count()) > 0) await control.click();
  }

  async signIn(email: string, password: string) {
    await this.selectTab("password");
    await this.page.locator("#password-login-email").fill(email);
    await this.page.locator("#password-login-password").fill(password);
    await this.page
      .locator("#password-login-form button[type='submit']")
      .click();
  }

  /** Magic link and email OTP are off: the password form alone, no method tabs. */
  async expectPasswordOnly() {
    await expect(this.page.locator("#password-login-form")).toBeVisible();
    await expect(this.page.getByRole("tablist")).toHaveCount(0);
    for (const name of [LOGIN_TABS.magicLink, LOGIN_TABS.emailOtp]) {
      await expect(this.page.getByRole("tab", { name })).toHaveCount(0);
    }
    await expect(this.page.locator("#magic-link-login-form")).toHaveCount(0);
    await expect(this.page.locator("#email-otp-login-form")).toHaveCount(0);
  }
}
