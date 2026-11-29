import { expect } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { seeded } from "../constants";
import { open, prepareContext } from "./app";
import { totpCode } from "./totp";

import type { E2eLocale } from "./app";
import type { Page } from "@playwright/test";

/** Where the seeded admin's authenticator secret lives between tests (git-ignored, see `.playwright`). */
const secretFile = path.resolve(
  import.meta.dirname,
  "../.playwright/admin-totp.json",
);

const readSecret = () => {
  try {
    return (JSON.parse(readFileSync(secretFile, "utf8")) as { secret: string })
      .secret;
  } catch {
    return null;
  }
};

const submitPassword = async (page: Page, locale: E2eLocale) => {
  await open(page, locale === "en" ? "/en/auth/login" : "/auth/login");
  await page.locator("#password-login-email").fill(seeded.admin.email);
  await page.locator("#password-login-password").fill(seeded.admin.password);
  await page.locator("#password-login-form button[type='submit']").click();
};

const challenge = (page: Page) =>
  page.locator("input[autocomplete='one-time-code']").first();

/**
 * Admin pages need a session that passed a second factor. The first call enrols the seeded
 * admin in an authenticator app through the real account screen (the secret is computed here,
 * as an app would), later calls answer the TOTP challenge. After a re-seed the admin is not
 * enrolled any more and the first call enrols again.
 */
export const signInAsAdmin = async (
  page: Page,
  baseURL: string,
  locale: E2eLocale,
) => {
  await submitPassword(page, locale);
  const outcome = await Promise.race([
    challenge(page)
      .waitFor({ state: "visible" })
      .then(() => "challenge" as const),
    page
      .waitForURL((url) => !url.pathname.includes("/auth/"))
      .then(() => "signed-in" as const),
  ]);
  await page.waitForLoadState("networkidle");
  const isChallenged = outcome === "challenge";

  if (!isChallenged) {
    await open(page, "/en/account/security");
    await page.getByRole("switch").first().click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("textbox", { name: "Password" })
      .fill(seeded.admin.password);
    await dialog.getByRole("button", { name: "Enable" }).click();
    await expect(dialog.getByRole("textbox", { name: "Code" })).toBeVisible();
    const secret = (await dialog.innerText()).match(/[A-Z2-7]{40,}/)?.[0];
    expect(secret, "the authenticator secret is shown").toBeTruthy();
    await dialog.getByRole("textbox", { name: "Code" }).fill(totpCode(secret!));
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(
      page.getByText("Code verified successfully!").first(),
    ).toBeVisible();

    mkdirSync(path.dirname(secretFile), { recursive: true });
    writeFileSync(secretFile, JSON.stringify({ secret }));

    /* A session opened before enrolment never passed the factor: sign in again. */
    await page.context().clearCookies();
    await prepareContext(page.context(), baseURL, locale);
    await submitPassword(page, locale);
    await expect(challenge(page)).toBeVisible();
  }

  const secret = readSecret();
  if (!secret) {
    throw new Error(
      "The admin is enrolled but its secret is unknown: run `pnpm db:seed` to reset the database.",
    );
  }
  await challenge(page).fill(totpCode(secret));
  await page.waitForURL((url) => !url.pathname.includes("/auth/"));
  await page.waitForLoadState("networkidle");
};
