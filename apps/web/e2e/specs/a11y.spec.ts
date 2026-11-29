import { expect, test } from "@playwright/test";

import { seeded } from "../constants";
import { signInAsAdmin } from "../helpers/admin";
import { appPath, open, prepareContext, signIn } from "../helpers/app";
import {
  collectBlockingViolations,
  expectNoBlockingViolations,
} from "../helpers/axe";

import type { E2eLocale } from "../helpers/app";

const LOCALES: E2eLocale[] = ["ar", "en"];
const EXPERIENCE = "/experiences/edge-of-the-world-sunset-hike";

const PUBLIC_PAGES = [
  ["home", "/"],
  ["search", "/experiences"],
  ["experience", EXPERIENCE],
  ["communities", "/communities"],
  ["community", "/communities/riyadh-hikers"],
  ["how it works", "/how-it-works"],
  ["help", "/help"],
  ["trust", "/trust"],
  ["contact", "/contact"],
  ["become a host", "/become-a-host"],
  ["terms", "/legal/terms-and-conditions"],
  ["login", "/auth/login"],
  ["register", "/auth/register"],
  ["forgot password", "/auth/password/forgot"],
] as const;

const GUEST_PAGES = [
  ["trips", "/trips"],
  ["messages", "/messages"],
  ["wishlist", "/wishlist"],
  ["notifications", "/notifications"],
  ["account", "/account"],
  ["account security", "/account/security"],
] as const;

const HOST_PAGES = [
  ["host overview", "/host"],
  ["host listings", "/host/listings"],
  ["host calendar", "/host/calendar"],
  ["host bookings", "/host/bookings"],
  ["host earnings", "/host/earnings"],
  ["host reviews", "/host/reviews"],
  ["listing wizard", "/host/listings/new"],
] as const;

const ADMIN_PAGES = [
  ["admin overview", "/admin"],
  ["admin listings", "/admin/listings?status=all"],
  ["admin users", "/admin/users"],
  ["admin reports", "/admin/reports"],
  ["admin payouts", "/admin/payouts"],
  ["admin content", "/admin/content"],
  ["admin audit", "/admin/audit"],
] as const;

/** Alpha journey E: axe finds no serious or critical violation on the main pages, in both languages. */
for (const locale of LOCALES) {
  test.describe(`axe, ${locale}`, () => {
    test.beforeEach(async ({ context, baseURL }) => {
      await prepareContext(context, baseURL!, locale);
    });

    for (const [name, path] of PUBLIC_PAGES) {
      test(`public: ${name}`, async ({ page }) => {
        await open(page, appPath(locale, path));
        await expectNoBlockingViolations(page, `${name} (${locale})`);
      });
    }

    test("public: home with the cookie notice showing", async ({
      browser,
      baseURL,
    }) => {
      const context = await browser.newContext({ baseURL });
      await prepareContext(context, baseURL!, locale, { keepNotice: true });
      const page = await context.newPage();
      await open(page, appPath(locale, "/"));
      await expectNoBlockingViolations(
        page,
        `home with cookie notice (${locale})`,
      );
      await context.close();
    });

    test("guest: signed-in pages, checkout and trips", async ({ page }) => {
      const problems: string[] = [];
      await signIn(page, locale, seeded.guest);
      for (const [name, path] of GUEST_PAGES) {
        await open(page, appPath(locale, path));
        problems.push(
          ...(await collectBlockingViolations(page, `${name} (${locale})`)),
        );
      }

      await open(page, appPath(locale, EXPERIENCE));
      const reserve = page.locator("a[href*='/checkout?slot=']").first();
      await open(page, (await reserve.getAttribute("href"))!);
      problems.push(
        ...(await collectBlockingViolations(page, `checkout (${locale})`)),
      );
      expect(problems).toEqual([]);
    });

    test("host: dashboard and listing wizard", async ({ page }) => {
      const problems: string[] = [];
      await signIn(page, locale, seeded.host);
      for (const [name, path] of HOST_PAGES) {
        await open(page, appPath(locale, path));
        problems.push(
          ...(await collectBlockingViolations(page, `${name} (${locale})`)),
        );
      }
      expect(problems).toEqual([]);
    });

    test("admin: moderation pages", async ({ page, baseURL }) => {
      const problems: string[] = [];
      await signInAsAdmin(page, baseURL!, locale);
      for (const [name, path] of ADMIN_PAGES) {
        await open(page, appPath(locale, path));
        problems.push(
          ...(await collectBlockingViolations(page, `${name} (${locale})`)),
        );
      }
      expect(problems).toEqual([]);
    });
  });
}
