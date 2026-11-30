/**
 * Host suspension and demotion take a host's live listings out of the catalogue and put back
 * exactly those afterwards (closeout #17, gaps A1–A3). REAL Postgres
 * (`<DATABASE_URL db>_test_hostsusp`), fake payment provider. Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { PASSWORD, setupBookingsTest } from "./bookings-fixtures";

import type { BookingsTest } from "./bookings-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
let t: BookingsTest;
let admin: { id: string; name: string };
let moderation: {
  banUser: (typeof import("../modules/admin/users/mutations"))["banUser"];
  unbanUser: (typeof import("../modules/admin/users/mutations"))["unbanUser"];
  changeUserRole: (typeof import("../modules/moderation/users"))["changeUserRole"];
  decideListing: (typeof import("../modules/moderation/listings"))["decideListing"];
};
let catalogue: typeof import("../modules/experiences/queries") &
  typeof import("../modules/experiences/detail");
let listWishlist: (typeof import("../modules/wishlist/service"))["listWishlist"];

beforeAll(async () => {
  t = await setupBookingsTest("hostsusp");
  moderation = {
    ...(await import("../modules/admin/users/mutations")),
    ...(await import("../modules/moderation/users")),
    ...(await import("../modules/moderation/listings")),
  };
  catalogue = {
    ...(await import("../modules/experiences/queries")),
    ...(await import("../modules/experiences/detail")),
  };
  ({ listWishlist } = await import("../modules/wishlist/service"));
  admin = { id: (await t.createUser("ADMIN")).id, name: "Admin" };
}, TIMEOUT);

afterAll(async () => {
  await t?.db.$client.end();
});

const listingOf = async (id: string) => {
  const [row] = await t.db
    .select()
    .from(t.schema.experience)
    .where(t.orm.eq(t.schema.experience.id, id));
  return row;
};

const setListing = (id: string, values: Record<string, unknown>) =>
  t.db
    .update(t.schema.experience)
    .set(values)
    .where(t.orm.eq(t.schema.experience.id, id));

const auditOf = async (action: string, targetId: string) =>
  (
    await t.db
      .select()
      .from(t.schema.adminAuditLog)
      .where(t.orm.eq(t.schema.adminAuditLog.targetId, targetId))
  ).filter((row) => row.action === action);

/** Every public surface a listing shows on. */
const visibility = async (
  listing: { experienceId: string; hostId: string },
  wisherId: string,
) => {
  const slug = listing.experienceId;
  const search = await catalogue.listExperiences(
    { hostId: listing.hostId, page: 1, pageSize: 20 },
    "en",
  );
  const sitemap = await catalogue.listPublicSlugs();
  const wishlist = await listWishlist(wisherId, "en", {
    page: 1,
    pageSize: 50,
  });
  return {
    search: search.items.some((item) => item.slug === slug),
    detail: (await catalogue.getExperienceBySlug(slug, "en")) !== null,
    sitemap: sitemap.some((row) => row.slug === slug),
    wishlist: wishlist.items.some((item) => item.slug === slug),
  };
};

const HIDDEN = {
  search: false,
  detail: false,
  sitemap: false,
  wishlist: false,
};
const SHOWN = { search: true, detail: true, sitemap: true, wishlist: true };

const tryCheckout = (guestId: string, slotId: string) =>
  t.service.createCheckout({
    userId: guestId,
    slotId,
    guests: 1,
    idempotencyKey: `k_${slotId}_${Date.now()}`,
  });

/** A host with one live listing, one they paused, one an admin suspended and one rejected. */
const hostWithListings = async () => {
  const host = await t.createUser("HOST");
  const live = await t.createListing({ hostId: host.id });
  const ownPause = await t.createListing({ hostId: host.id });
  const adminLock = await t.createListing({ hostId: host.id });
  const rejected = await t.createListing({ hostId: host.id });
  await setListing(ownPause.experienceId, { status: "PAUSED" });
  await setListing(adminLock.experienceId, {
    status: "PAUSED",
    suspendedByAdmin: true,
  });
  await setListing(rejected.experienceId, {
    status: "REJECTED",
    suspendedByAdmin: true,
  });
  const guest = await t.signIn();
  await t.db
    .insert(t.schema.favorite)
    .values({ userId: guest.id, experienceId: live.experienceId });
  return { host, live, ownPause, adminLock, rejected, guest };
};

const statuses = async (ids: string[]) =>
  Promise.all(
    ids.map(async (id) => {
      const row = await listingOf(id);
      return [row?.status, row?.suspendedByAdmin, row?.pausedBySuspension];
    }),
  );

describe("suspending a host (A1)", () => {
  it(
    "hides their live listings everywhere and refuses checkout; the guest keeps the trip",
    async () => {
      const { host, live, guest } = await hostWithListings();
      const trip = await t.confirmedBooking(live.slotId, 1, guest.id);
      expect(await visibility(live, guest.id)).toEqual(SHOWN);

      await moderation.banUser({
        userId: host.id,
        input: { banReason: "spam" },
        actor: admin,
      });

      expect(await visibility(live, guest.id)).toEqual(HIDDEN);
      expect(await listingOf(live.experienceId)).toMatchObject({
        status: "PAUSED",
        pausedBySuspension: true,
      });
      await expect(
        tryCheckout((await t.createUser()).id, live.slotId),
      ).rejects.toMatchObject({ status: 404 });
      const [audit] = await auditOf("user.suspend", host.id);
      expect(audit?.metadata).toMatchObject({ listingsPaused: 1 });

      /* Existing confirmed bookings are left alone (A4 is the owner's call). */
      expect((await t.bookingOf(trip.bookingId))?.status).toBe("CONFIRMED");
      const read = await t.call(`/bookings/${trip.bookingId}`, guest);
      expect(read.status).toBe(200);
    },
    TIMEOUT,
  );

  it(
    "unsuspending restores only the listings the suspension paused",
    async () => {
      const { host, live, ownPause, adminLock, rejected, guest } =
        await hostWithListings();
      const others = [
        ownPause.experienceId,
        adminLock.experienceId,
        rejected.experienceId,
      ];
      const before = await statuses(others);

      await moderation.banUser({ userId: host.id, input: {}, actor: admin });
      expect(await statuses(others)).toEqual(before);
      await moderation.unbanUser({ userId: host.id, actor: admin });

      expect(await listingOf(live.experienceId)).toMatchObject({
        status: "APPROVED",
        pausedBySuspension: false,
      });
      expect(await statuses(others)).toEqual(before);
      expect(await visibility(live, guest.id)).toEqual(SHOWN);
      const [audit] = await auditOf("user.unsuspend", host.id);
      expect(audit?.metadata).toMatchObject({ listingsRestored: 1 });
    },
    TIMEOUT,
  );

  it(
    "brings the listings back when a timed ban lapses at the next sign-in",
    async () => {
      const host = await t.signIn({ role: "HOST" });
      const live = await t.createListing({ hostId: host.id });
      await moderation.banUser({
        userId: host.id,
        input: { banExpiresIn: 3600 },
        actor: admin,
      });
      expect((await listingOf(live.experienceId))?.status).toBe("PAUSED");

      await t.db
        .update(t.schema.user)
        .set({ banExpires: new Date(Date.now() - 1000) })
        .where(t.orm.eq(t.schema.user.id, host.id));
      const [account] = await t.db
        .select({ email: t.schema.user.email })
        .from(t.schema.user)
        .where(t.orm.eq(t.schema.user.id, host.id));
      const { auth } = await import("@workspace/auth/server");
      const signedIn = await auth.api.signInEmail({
        body: { email: account?.email ?? "", password: PASSWORD },
        asResponse: true,
      });
      expect(signedIn.status).toBe(200);

      await vi.waitFor(async () => {
        expect((await listingOf(live.experienceId))?.status).toBe("APPROVED");
      });
    },
    TIMEOUT,
  );
});

describe("demoting a host (A2)", () => {
  it(
    "pauses their live listings (checkout refused), and re-promotion restores only those",
    async () => {
      const { host, live, ownPause, guest } = await hostWithListings();
      const role = (to: "GUEST" | "HOST") =>
        moderation.changeUserRole({
          userId: host.id,
          role: to,
          confirmAdmin: false,
          actor: admin,
        });

      await role("GUEST");
      expect(await visibility(live, guest.id)).toEqual(HIDDEN);
      /* The host is not banned: only the pause stops this checkout. */
      await expect(
        tryCheckout((await t.createUser()).id, live.slotId),
      ).rejects.toMatchObject({ code: "bookings:error.slotUnavailable" });
      const [demoted] = await auditOf("user.role.change", host.id);
      expect(demoted?.metadata).toMatchObject({ listingsPaused: 1 });

      await role("HOST");
      expect(await visibility(live, guest.id)).toEqual(SHOWN);
      expect((await listingOf(ownPause.experienceId))?.status).toBe("PAUSED");
    },
    TIMEOUT,
  );

  it(
    "ban → demote → unban keeps the listings hidden until the host role is back",
    async () => {
      const { host, live } = await hostWithListings();
      await moderation.banUser({ userId: host.id, input: {}, actor: admin });
      await moderation.changeUserRole({
        userId: host.id,
        role: "GUEST",
        confirmAdmin: false,
        actor: admin,
      });
      await moderation.unbanUser({ userId: host.id, actor: admin });
      expect((await listingOf(live.experienceId))?.status).toBe("PAUSED");

      await moderation.changeUserRole({
        userId: host.id,
        role: "HOST",
        confirmAdmin: false,
        actor: admin,
      });
      expect((await listingOf(live.experienceId))?.status).toBe("APPROVED");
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
      const { host, ownPause } = await hostWithListings();
      await moderation.banUser({ userId: host.id, input: {}, actor: admin });
      const { version = 0 } = (await listingOf(ownPause.experienceId)) ?? {};

      await expect(
        setListingPaused(host.id, ownPause.experienceId, {
          paused: false,
          version,
        }),
      ).rejects.toMatchObject({ code: "host:error.listingLocked" });
      expect((await listingOf(ownPause.experienceId))?.status).toBe("PAUSED");
    },
    TIMEOUT,
  );

  it(
    "an admin demoted to guest gets the paused listings back by becoming a host",
    async () => {
      const { becomeHost } = await import("../modules/host/profile");
      const owner = await t.createUser("ADMIN");
      const live = await t.createListing({ hostId: owner.id });
      await moderation.changeUserRole({
        userId: owner.id,
        role: "GUEST",
        confirmAdmin: false,
        actor: admin,
      });
      expect((await listingOf(live.experienceId))?.status).toBe("PAUSED");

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
      expect((await listingOf(live.experienceId))?.status).toBe("APPROVED");
    },
    TIMEOUT,
  );
});

describe("approving for an inactive host (A3)", () => {
  it(
    "refuses to approve, or restore into live, a listing of a suspended or demoted host",
    async () => {
      const { host, adminLock } = await hostWithListings();
      const pending = await t.createListing({ hostId: host.id });
      await setListing(pending.experienceId, { status: "PENDING" });
      const decide = async (id: string, decision: "approve" | "restore") =>
        moderation.decideListing({
          id,
          decision,
          version: (await listingOf(id))?.version ?? 0,
          actor: admin,
        });

      await moderation.banUser({ userId: host.id, input: {}, actor: admin });
      for (const [id, decision] of [
        [pending.experienceId, "approve"],
        [adminLock.experienceId, "restore"],
      ] as const) {
        await expect(decide(id, decision)).rejects.toMatchObject({
          status: 409,
          code: "moderation:error.hostInactive",
        });
      }

      await moderation.unbanUser({ userId: host.id, actor: admin });
      await moderation.changeUserRole({
        userId: host.id,
        role: "GUEST",
        confirmAdmin: false,
        actor: admin,
      });
      await expect(
        decide(pending.experienceId, "approve"),
      ).rejects.toMatchObject({ code: "moderation:error.hostInactive" });
      expect((await listingOf(pending.experienceId))?.status).toBe("PENDING");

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
