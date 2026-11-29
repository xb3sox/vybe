import { expect, test } from "@playwright/test";

import { seeded } from "../constants";
import { open, prepareContext, signIn } from "../helpers/app";
import { t } from "../helpers/i18n";
import { generatePng } from "../helpers/image";

const locale = "en";
const stamp = Date.now().toString(36);
const title = `E2E Falcon Lookout ${stamp}`;

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ context, baseURL }) => {
  await prepareContext(context, baseURL!, locale);
});

/** Alpha journey B: a seeded host builds a listing with one generated photo and sends it for review. */
test("host creates a listing with a photo and submits it for review", async ({
  page,
}) => {
  await signIn(page, locale, seeded.host);
  await open(page, "/en/host/listings/new");

  /* Basics */
  await page
    .getByRole("textbox", { name: "Arabic" })
    .first()
    .fill(`مرصد الصقور ${stamp}`);
  await page.getByRole("textbox", { name: "English" }).first().fill(title);
  await page.getByRole("button", { name: "Next" }).click();

  /* Details */
  await page
    .getByRole("textbox", { name: "Arabic" })
    .nth(0)
    .fill(
      "نصعد معاً إلى مرصد الصقور عند الغروب، مع قهوة ومرشد يشرح الطيور والمكان.",
    );
  await page
    .getByRole("textbox", { name: "English" })
    .nth(0)
    .fill(
      "We climb to the falcon lookout at sunset with coffee and a guide who explains the birds and the place.",
    );
  await page
    .getByRole("textbox", { name: "Arabic" })
    .nth(1)
    .fill("عند بوابة المرصد");
  await page
    .getByRole("textbox", { name: "English" })
    .nth(1)
    .fill("At the lookout gate");
  await page.getByRole("button", { name: "Next" }).click();

  /* Price and group */
  await page.getByRole("textbox", { name: "Price per person" }).fill("150");
  await page.getByRole("button", { name: "Next" }).click();

  /* One generated photo */
  await page.locator("input[type='file']").setInputFiles({
    name: "lookout.png",
    mimeType: "image/png",
    buffer: generatePng(),
  });
  await expect(page.getByRole("img", { name: "Photo 1" })).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();

  /* Review, then send. */
  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(page).toHaveURL(/\/host\/listings$/);

  /* It now sits in the host's listings, waiting for a moderator. */
  const card = page.getByRole("listitem").filter({ hasText: title });
  await expect(card).toContainText("In review");
});

/**
 * Alpha journey C: an admin approves that listing and it shows in public search.
 * TODO(security-hardening): admins will need a second factor once that branch lands on `v2`;
 * until then the seeded admin signs in with the password alone.
 */
test("admin approves the listing and it appears in public search", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, locale, seeded.admin);
  await open(page, "/en/admin/listings?status=PENDING");

  await page.getByRole("link", { name: title }).click();
  await expect(
    page.getByRole("heading", { name: title, level: 1 }),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");

  await page
    .getByRole("button", {
      name: t(locale, "moderation:listings.actions.approve"),
    })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", {
      name: t(locale, "moderation:listings.actions.approve"),
    })
    .click();
  await expect(
    page.getByText(t(locale, "moderation:listings.toast.approved")).first(),
  ).toBeVisible();

  /* Anyone can find it now: a signed-out visitor searching for it by name. */
  const visitor = await browser.newContext({ baseURL });
  await prepareContext(visitor, baseURL!, locale);
  const guestPage = await visitor.newPage();
  await open(guestPage, `/en/experiences?q=${encodeURIComponent(title)}`);
  await expect(
    guestPage.getByRole("heading", { name: title, level: 3 }),
  ).toBeVisible();
  await visitor.close();
});
