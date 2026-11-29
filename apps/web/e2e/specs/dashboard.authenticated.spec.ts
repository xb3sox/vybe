import { expect, test } from "@playwright/test";

import { SettingsPage } from "../pages/settings.page";

test("user can open account settings with a persisted session", async ({
  page,
}) => {
  const settings = new SettingsPage(page);

  await settings.goto();
  await settings.waitForReady();

  await expect(page.locator("#user-edit-name")).not.toHaveValue("");
});
