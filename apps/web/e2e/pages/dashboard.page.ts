import { expect, type Page } from "@playwright/test";

import { pathsConfig } from "~/config/paths";

/** Landing surface after sign-in (Vybe has no /dashboard: users land on the account page). */
export class DashboardPage {
  constructor(private readonly page: Page) {}

  async goto() {
    await this.page.goto(pathsConfig.account.index);
    await expect(this.page).toHaveURL(/\/account/);
  }

  async waitForReady() {
    await expect(this.page).not.toHaveURL(/\/auth\//);
  }
}
