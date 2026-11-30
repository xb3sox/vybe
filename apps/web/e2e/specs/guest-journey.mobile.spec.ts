import { expect, test } from "@playwright/test";

import {
  appPath,
  open,
  prepareContext,
  registerVerifiedGuest,
} from "../helpers/app";
import { t, tPattern } from "../helpers/i18n";

const locale = "ar";

test.beforeEach(async ({ context, baseURL }) => {
  await prepareContext(context, baseURL!, locale);
});

/**
 * Alpha journey A: a new guest on a phone, in Arabic, from sign-up to a refunded
 * cancellation, paying with the fake provider.
 */
test("guest signs up, verifies, books 2 guests, pays, then cancels with a refund", async ({
  page,
}) => {
  /* Sign up and verify through the link Mailpit received; the session starts on its own. */
  await registerVerifiedGuest(page, locale);

  /* Search by city from the home page, then open the first result. */
  await open(page, appPath(locale, "/"));
  const search = page.getByRole("search");
  await search.getByRole("combobox").first().selectOption("Riyadh");
  await search.getByRole("button").last().click();
  await expect(page).toHaveURL(/\/experiences\?.*city=Riyadh/);
  await page.waitForLoadState("networkidle");
  await page
    .getByRole("main")
    .getByRole("link", { name: /.+/ })
    .filter({ has: page.getByRole("heading", { level: 3 }) })
    .first()
    .click();
  await expect(page).toHaveURL(/\/experiences\/[^/?]+$/);
  await page.waitForLoadState("networkidle");

  /* Save it to the wishlist (a body-less PUT through the Next route): it stays saved after a reload. */
  const title = (
    await page.getByRole("heading", { level: 1 }).innerText()
  ).trim();
  const savedOnServer = page.waitForResponse(
    (response) =>
      response.url().includes("/api/wishlist/") &&
      response.request().method() === "PUT",
  );
  await page
    .getByRole("main")
    .getByRole("button", { name: t(locale, "wishlist:save.add", { title }) })
    .first()
    .click();
  expect((await savedOnServer).status()).toBe(200);
  const saved = page
    .getByRole("main")
    .getByRole("button", { name: t(locale, "wishlist:save.remove", { title }) })
    .first();
  await expect(saved).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(saved).toHaveAttribute("aria-pressed", "true");

  /* Two guests, then reserve. */
  const booking = page.getByRole("complementary", {
    name: t(locale, "experiences:detail.booking.title"),
  });
  await booking
    .getByRole("button", {
      name: t(locale, "experiences:detail.booking.increase"),
    })
    .click();
  await expect(booking.getByRole("status")).toHaveText(/2|٢/);
  await booking
    .getByRole("link", {
      name: t(locale, "experiences:detail.booking.reserve"),
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/checkout\?.*guests=2/);
  await page.waitForLoadState("networkidle");

  /* Pay with the fake provider: confirm, then approve on its page. */
  await page
    .getByRole("button", { name: tPattern(locale, "bookings:checkout.pay") })
    .click();
  await expect(page).toHaveURL(/\/checkout\/pay\?ref=fake_/);
  await page.waitForLoadState("networkidle");
  await page
    .getByRole("button", { name: tPattern(locale, "bookings:pay.approve") })
    .click();
  await expect(page).toHaveURL(/\/checkout\/return/);
  await expect(
    page.getByRole("heading", {
      name: t(locale, "bookings:return.confirmed.title"),
    }),
  ).toBeVisible();

  /* The trip is there, confirmed. */
  await page
    .getByRole("link", { name: t(locale, "bookings:return.viewTrip") })
    .click();
  await expect(page).toHaveURL(/\/trips\/[^/]+$/);
  await page.waitForLoadState("networkidle");
  const cancelOpen = page.getByRole("button", {
    name: t(locale, "bookings:cancel.open"),
  });
  await expect(cancelOpen).toBeVisible();

  /* Cancel inside the free window: full refund. */
  await cancelOpen.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: t(locale, "bookings:cancel.submit") })
    .click();

  /*
   * The refund is on the receipt and nothing is left paid. Scoped to the page body: the
   * footer's "refunds" link also contains the word and used to satisfy this check on its own.
   */
  const payments = page
    .getByRole("main")
    .getByRole("list")
    .filter({
      has: page.getByText(t(locale, "bookings:receipt.refund")),
    });
  await expect(
    payments.getByText(t(locale, "bookings:receipt.refund")),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: t(locale, "bookings:cancel.open") }),
  ).toHaveCount(0);

  /* Fully refunded: the net amount paid is zero riyals. */
  const netPaid = page
    .getByText(t(locale, "bookings:receipt.netPaid"))
    .locator("xpath=following::dd[1]");
  await expect(netPaid).toHaveText(/^\W*(0|٠)(\W|$)/);
});
