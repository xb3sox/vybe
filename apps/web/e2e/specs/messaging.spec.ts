import { expect, test } from "@playwright/test";

import { seeded } from "../constants";
import { open, prepareContext, signIn } from "../helpers/app";
import { t } from "../helpers/i18n";

const locale = "en";
const stamp = Date.now().toString(36);

/** Alpha journey D: a guest writes to the host from the listing, the host sees it unread and replies. */
test("guest messages the host, the host sees the unread badge and replies", async ({
  browser,
  baseURL,
}) => {
  const guestContext = await browser.newContext({ baseURL });
  const hostContext = await browser.newContext({ baseURL });
  await prepareContext(guestContext, baseURL!, locale);
  await prepareContext(hostContext, baseURL!, locale);
  const guest = await guestContext.newPage();
  const host = await hostContext.newPage();

  const question = `Is parking available? (${stamp})`;
  const answer = `Yes, free parking at the gate. (${stamp})`;

  /* Guest: open a listing of that host and start the conversation. */
  await signIn(guest, locale, { ...seeded.guest, email: "sara@vybe.test" });
  await open(guest, "/en/experiences/edge-of-the-world-sunset-hike");
  await guest
    .getByRole("button", { name: t(locale, "messages:entry.messageHost") })
    .click();
  await expect(guest).toHaveURL(/\/messages\/[^/]+$/);
  await guest.waitForLoadState("networkidle");
  const compose = guest.getByRole("textbox", { name: "Write a message" });
  await compose.fill(question);
  await guest.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    guest.getByRole("region", { name: /Messages with/ }),
  ).toContainText(question);

  /* Host: the header badge announces unread conversations; open it and reply. */
  await signIn(host, locale, seeded.host);
  await expect(
    host.getByRole("link", { name: /^Messages, \d+/ }),
  ).toBeVisible();
  await open(host, "/en/messages");
  const thread = host.getByRole("link", {
    name: new RegExp(question.replaceAll(/[()?]/g, String.raw`\$&`)),
  });
  await expect(thread.getByRole("img", { name: /^Unread: \d+/ })).toBeVisible();
  await thread.click();
  await expect(host).toHaveURL(/\/messages\/[^/]+$/);
  await host.waitForLoadState("networkidle");
  await host.getByRole("textbox", { name: "Write a message" }).fill(answer);
  await host.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    host.getByRole("region", { name: /Messages with/ }),
  ).toContainText(answer);

  /* Guest: the reply arrives. */
  await expect(async () => {
    await guest.reload();
    await expect(
      guest.getByRole("region", { name: /Messages with/ }),
    ).toContainText(answer);
  }).toPass({ timeout: 30_000 });

  await guestContext.close();
  await hostContext.close();
});
