import { expect } from "@playwright/test";

import { newUserPassword } from "../constants";
import { t } from "./i18n";
import { waitForVerificationLink } from "./mailbox";

import type { BrowserContext, Locator, Page } from "@playwright/test";

export type E2eLocale = "ar" | "en";

const CONSENT_COOKIE = "vybe_consent";

/**
 * Arabic is the default and has no URL prefix; English lives under `/en`.
 * The `locale` cookie decides what the server renders for unprefixed paths.
 */
export const localePrefix = (locale: E2eLocale) =>
  locale === "ar" ? "" : "/en";

export const appPath = (locale: E2eLocale, path: string) =>
  `${localePrefix(locale)}${path === "/" && locale === "en" ? "" : path}` ||
  "/";

/** Sets the locale cookie, and answers the cookie notice unless `keepNotice` is set. */
export const prepareContext = async (
  context: BrowserContext,
  baseURL: string,
  locale: E2eLocale,
  options: { keepNotice?: boolean } = {},
) => {
  await context.addCookies([
    { name: "locale", value: locale, url: baseURL },
    ...(options.keepNotice
      ? []
      : [{ name: CONSENT_COOKIE, value: "essential", url: baseURL }]),
  ]);
};

/**
 * Opens a page and waits until React has taken over (no pending requests), so the
 * first click is not lost on a half-hydrated page.
 */
export const open = async (page: Page, path: string) => {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
};

export const signIn = async (
  page: Page,
  locale: E2eLocale,
  account: { email: string; password: string },
) => {
  await open(page, appPath(locale, "/auth/login"));
  await page.locator("#password-login-email").fill(account.email);
  await page.locator("#password-login-password").fill(account.password);
  await page.locator("#password-login-form button[type='submit']").click();
  await page.waitForURL((url) => !url.pathname.includes("/auth/"));
  await page.waitForLoadState("networkidle");
};

export const uniqueEmail = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}@vybe.test`;

/** Waits for the toast/alert region to settle so a click is not eaten by an animation. */
export const expectVisibleHeading = async (
  page: Page,
  name: string | RegExp,
) => {
  await expect(page.getByRole("heading", { name }).first()).toBeVisible();
};

/**
 * Signs a brand-new guest up through the form and verifies the e-mail from Mailpit
 * (the session starts by itself). Returns the address, for tests that need it again.
 */
export const registerVerifiedGuest = async (page: Page, locale: E2eLocale) => {
  const email = uniqueEmail("guest");

  await open(page, appPath(locale, "/auth/register"));
  await page.locator("#register-email").fill(email);
  await page.locator("#register-password").fill(newUserPassword);
  await page.locator("#register-form button[type='submit']").click();
  await expect(
    page.getByRole("heading", {
      name: t(locale, "auth:register.success.title"),
    }),
  ).toBeVisible();

  await page.goto(await waitForVerificationLink(email));
  await page.waitForLoadState("networkidle");
  await expect(
    page.getByRole("button", { name: t(locale, "shell:nav.userMenu") }),
  ).toBeVisible();

  return email;
};

/** Presses Tab until `target` has focus (fails after `limit` presses): a keyboard user can reach it. */
export const tabTo = async (page: Page, target: Locator, limit = 80) => {
  for (let step = 0; step < limit; step++) {
    if (await target.evaluate((node) => node === document.activeElement))
      return;
    await page.keyboard.press("Tab");
  }
  await expect(target, "reachable with the Tab key").toBeFocused();
};
