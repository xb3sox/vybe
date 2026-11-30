/**
 * No way back to live for an inactive host (closeout #17, gap A3), the other routes back for
 * an active one, and the 0032 backfill for hosts suspended or demoted before the rule. REAL
 * Postgres (`<DATABASE_URL db>_test_hostappr`). Never weaken these.
 */
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupHostSuspension, TIMEOUT } from "./host-suspension.fixtures";

import type { HostSuspensionTest } from "./host-suspension.fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

let s: HostSuspensionTest;

beforeAll(async () => {
  s = await setupHostSuspension("hostappr");
}, TIMEOUT);

afterAll(async () => {
  await s?.t.db.$client.end();
});

describe("approving for an inactive host (A3)", () => {
  it(
    "refuses to approve, or restore into live, a listing of a suspended or demoted host",
    async () => {
      const { host, adminLock } = await s.hostWithListings();
      const pending = await s.t.createListing({ hostId: host.id });
      await s.setListing(pending.experienceId, { status: "PENDING" });
      const decide = async (id: string, decision: "approve" | "restore") =>
        s.moderation.decideListing({
          id,
          decision,
          version: (await s.listingOf(id))?.version ?? 0,
          actor: s.admin,
        });

      await s.moderation.banUser({
        userId: host.id,
        input: {},
        actor: s.admin,
      });
      for (const [id, decision] of [
        [pending.experienceId, "approve"],
        [adminLock.experienceId, "restore"],
      ] as const) {
        await expect(decide(id, decision)).rejects.toMatchObject({
          status: 409,
          code: "moderation:error.hostInactive",
        });
      }

      await s.moderation.unbanUser({ userId: host.id, actor: s.admin });
      await s.setRole(host.id, "GUEST");
      await expect(
        decide(pending.experienceId, "approve"),
      ).rejects.toMatchObject({ code: "moderation:error.hostInactive" });
      expect((await s.listingOf(pending.experienceId))?.status).toBe("PENDING");

      const { getTranslation } = await import("@workspace/i18n/server");
      for (const [locale, word] of [
        ["en", "suspended"],
        ["ar", "معلّق"],
      ]) {
        const { t: translate } = await getTranslation({ locale });
        expect(translate("moderation:error.hostInactive")).toContain(word);
      }
    },
    TIMEOUT,
  );
});

describe("other ways back to live", () => {
  it(
    "a suspended host cannot resume a listing they paused themselves",
    async () => {
      const { setListingPaused } =
        await import("../modules/host/listing-pause");
      const { host, ownPause } = await s.hostWithListings();
      await s.moderation.banUser({
        userId: host.id,
        input: {},
        actor: s.admin,
      });
      const { version = 0 } = (await s.listingOf(ownPause.experienceId)) ?? {};

      await expect(
        setListingPaused(host.id, ownPause.experienceId, {
          paused: false,
          version,
        }),
      ).rejects.toMatchObject({ code: "host:error.listingLocked" });
      expect((await s.listingOf(ownPause.experienceId))?.status).toBe("PAUSED");
    },
    TIMEOUT,
  );

  it(
    "an admin demoted to guest gets the paused listings back by becoming a host",
    async () => {
      const { becomeHost } = await import("../modules/host/profile");
      const owner = await s.t.createUser("ADMIN");
      const live = await s.t.createListing({ hostId: owner.id });
      await s.setRole(owner.id, "GUEST");
      expect((await s.listingOf(live.experienceId))?.status).toBe("PAUSED");

      await becomeHost(
        { id: owner.id, name: "Owner" },
        {
          displayName: "Owner",
          bioAr: "",
          bioEn: "",
          city: "Riyadh",
          phone: "+966500000000",
        },
      );
      expect((await s.listingOf(live.experienceId))?.status).toBe("APPROVED");
    },
    TIMEOUT,
  );
});

describe("0032 backfill", () => {
  it(
    "pauses live listings of hosts suspended or demoted before the rule, and unban restores them",
    async () => {
      const { t } = s;
      const banned = await s.hostWithListings();
      const demoted = await t.createUser("HOST");
      const demotedLive = await t.createListing({ hostId: demoted.id });
      const active = await t.createListing();
      /* Old state: changed without the rule (as before this fix). */
      await t.db
        .update(t.schema.user)
        .set({ banned: true })
        .where(t.orm.eq(t.schema.user.id, banned.host.id));
      await t.db
        .update(t.schema.user)
        .set({ role: "GUEST" })
        .where(t.orm.eq(t.schema.user.id, demoted.id));
      const others = [banned.ownPause, banned.adminLock, banned.rejected];
      const before = await Promise.all(
        others.map((row) => s.listingOf(row.experienceId)),
      );

      const migration = await readFile(
        new URL(
          "../../../db/migrations/0032_host_suspension_backfill.sql",
          import.meta.url,
        ),
        "utf8",
      );
      await t.db.execute(t.orm.sql.raw(migration));

      for (const id of [banned.live.experienceId, demotedLive.experienceId]) {
        expect(await s.listingOf(id)).toMatchObject({
          status: "PAUSED",
          pausedBySuspension: true,
        });
      }
      expect((await s.listingOf(active.experienceId))?.status).toBe("APPROVED");
      expect(
        await Promise.all(others.map((row) => s.listingOf(row.experienceId))),
      ).toEqual(before);

      await s.moderation.unbanUser({ userId: banned.host.id, actor: s.admin });
      expect((await s.listingOf(banned.live.experienceId))?.status).toBe(
        "APPROVED",
      );
    },
    TIMEOUT,
  );
});
