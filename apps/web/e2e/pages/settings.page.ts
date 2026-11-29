import { expect, type Page } from "@playwright/test";

import { pathsConfig } from "~/config/paths";

export class SettingsPage {
  constructor(private readonly page: Page) {}

  async goto() {
    await this.page.goto(pathsConfig.account.index);
    await expect(this.page).toHaveURL(/\/account/);
  }

  async waitForReady() {
    await expect(this.page.locator("#user-edit-name")).toBeVisible();
  }
}
