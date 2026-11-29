import { expect, test } from "@playwright/test";

import { seeded } from "../constants";
import {
  appPath,
  open,
  prepareContext,
  registerVerifiedGuest,
  signIn,
  tabTo,
} from "../helpers/app";
import { t, tPattern } from "../helpers/i18n";
import { generatePng } from "../helpers/image";

/**
 * Keyboard-only walks (issues #47 and #78): every control of the booking flow and of the
 * listing wizard can be reached with Tab and used with Enter, Space or the arrow keys.
 */
test.describe("keyboard", () => {
  for (const locale of ["ar", "en"] as const) {
    test(`booking flow, ${locale}: pick guests, reserve, pay and see the trip`, async ({
      page,
      baseURL,
      context,
    }) => {
      await prepareContext(context, baseURL!, locale);
      await registerVerifiedGuest(page, locale);
      await open(
        page,
        appPath(locale, "/experiences/edge-of-the-world-sunset-hike"),
      );

      const booking = page.getByRole("complementary", {
        name: t(locale, "experiences:detail.booking.title"),
      });

      /* A second guest with the keyboard, then reserve: a link, so Enter. */
      const more = booking.getByRole("button", {
        name: t(locale, "experiences:detail.booking.increase"),
      });
      await tabTo(page, more);
      await page.keyboard.press("Enter");
      await expect(booking.getByRole("status")).toHaveText(/2|٢/);

      const reserve = booking.getByRole("link", {
        name: t(locale, "experiences:detail.booking.reserve"),
        exact: true,
      });
      await tabTo(page, reserve);
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/checkout\?.*guests=2/);
      await page.waitForLoadState("networkidle");

      /* Checkout: the pay button, with a visible focus indicator. */
      const pay = page.getByRole("button", {
        name: tPattern(locale, "bookings:checkout.pay"),
      });
      await tabTo(page, pay);
      expect(
        await pay.evaluate((node) => {
          const style = getComputedStyle(node);
          return style.outlineStyle !== "none" || style.boxShadow !== "none";
        }),
        "the focused pay button shows a focus indicator",
      ).toBe(true);
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/checkout\/pay\?ref=fake_/);
      await page.waitForLoadState("networkidle");

      /* Fake provider: choose a method with the arrow keys, approve with Enter. */
      const methods = page.getByRole("radio");
      await tabTo(page, methods.first());
      await page.keyboard.press("ArrowDown");
      await expect(methods.nth(1)).toBeChecked();
      const approve = page.getByRole("button", {
        name: tPattern(locale, "bookings:pay.approve"),
      });
      await tabTo(page, approve);
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/checkout\/return/);

      const trip = page.getByRole("link", {
        name: t(locale, "bookings:return.viewTrip"),
      });
      await tabTo(page, trip);
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/trips\/[^/]+$/);

      /* The cancel dialog traps focus, closes on Escape and hands focus back. */
      await page.waitForLoadState("networkidle");
      const cancelOpen = page.getByRole("button", {
        name: t(locale, "bookings:cancel.open"),
      });
      await tabTo(page, cancelOpen);
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      for (let step = 0; step < 6; step++) {
        await page.keyboard.press("Tab");
        /* The focus guards hand focus back on the next frame, so poll instead of reading once. */
        await expect
          .poll(() =>
            dialog.evaluate((node) => node.contains(document.activeElement)),
          )
          .toBe(true);
      }
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(cancelOpen).toBeFocused();
    });
  }

  test("listing wizard, en: fill every step and reach the review with the keyboard", async ({
    page,
    baseURL,
    context,
  }) => {
    await prepareContext(context, baseURL!, "en");
    await signIn(page, "en", seeded.host);
    await open(page, "/en/host/listings/new");

    const next = page.getByRole("button", { name: "Next" });

    /* Basics: type into the focused title fields. */
    const titleAr = page.getByRole("textbox", { name: "Arabic" }).first();
    await tabTo(page, titleAr);
    await page.keyboard.type("رحلة بلا فأرة");
    await page.keyboard.press("Tab");
    await page.keyboard.type("Keyboard only trip");
    await tabTo(page, next);
    await page.keyboard.press("Enter");

    /* Details: an empty step announces what is missing instead of moving on. */
    await expect(page.getByText("Step 2 of 5")).toBeVisible();
    await tabTo(page, next);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert").first()).toBeVisible();
    await expect(page.getByText("Step 2 of 5")).toBeVisible();

    const typeInto = async (
      name: "Arabic" | "English",
      index: number,
      text: string,
    ) => {
      const field = page.getByRole("textbox", { name }).nth(index);
      await tabTo(page, field);
      await page.keyboard.type(text);
    };
    await typeInto(
      "Arabic",
      0,
      "نصعد معاً إلى المرصد عند الغروب، مع قهوة ومرشد يشرح المكان.",
    );
    await typeInto(
      "English",
      0,
      "We climb to the lookout at sunset with coffee and a guide who explains the place.",
    );
    await typeInto("Arabic", 1, "عند البوابة");
    await typeInto("English", 1, "At the gate");
    await tabTo(page, next);
    await page.keyboard.press("Enter");

    /* Pricing */
    await expect(page.getByText("Step 3 of 5")).toBeVisible();
    const price = page.getByRole("textbox", { name: "Price per person" });
    await tabTo(page, price);
    await page.keyboard.press("Control+A");
    await page.keyboard.type("150");
    await tabTo(page, next);
    await page.keyboard.press("Enter");

    /* Photos: the button opens the file chooser. */
    await expect(page.getByText("Step 4 of 5")).toBeVisible();
    const add = page.getByRole("button", { name: "Add photos" });
    await tabTo(page, add);
    const chooser = page.waitForEvent("filechooser");
    await page.keyboard.press("Enter");
    await (
      await chooser
    ).setFiles({
      name: "kbd.png",
      mimeType: "image/png",
      buffer: generatePng(),
    });
    await expect(page.getByRole("img", { name: "Photo 1" })).toBeVisible();
    await tabTo(page, next);
    await page.keyboard.press("Enter");

    /* Review reached, ready to send. */
    await expect(page.getByText("Step 5 of 5")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Send for review" }),
    ).toBeVisible();
  });
});
