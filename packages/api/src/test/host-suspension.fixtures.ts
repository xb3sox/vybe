/**
 * Shared setup for the host suspension / demotion tests (closeout #17, gaps A1–A3): the
 * bookings harness (real Postgres, fake payment provider) plus the moderation services and
 * every public catalogue read a listing shows up in.
 */
import { setupBookingsTest } from "./bookings-fixtures";

export const TIMEOUT = 180_000;

export const HIDDEN = {
  search: false,
  detail: false,
  sitemap: false,
  wishlist: false,
};
export const SHOWN = {
  search: true,
  detail: true,
  sitemap: true,
  wishlist: true,
};

export const setupHostSuspension = async (suffix: string) => {
  const t = await setupBookingsTest(suffix);
  const moderation = {
    ...(await import("../modules/admin/users/mutations")),
    ...(await import("../modules/moderation/users")),
    ...(await import("../modules/moderation/listings")),
  };
  const catalogue = {
    ...(await import("../modules/experiences/queries")),
    ...(await import("../modules/experiences/detail")),
  };
  const { listWishlist } = await import("../modules/wishlist/service");
  const admin = { id: (await t.createUser("ADMIN")).id, name: "Admin" };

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

  /** Every public surface a listing shows on (rails, similar and community tabs share `isPublic`). */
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

  const setRole = (userId: string, role: "GUEST" | "HOST") =>
    moderation.changeUserRole({
      userId,
      role,
      confirmAdmin: false,
      actor: admin,
    });

  return {
    t,
    moderation,
    admin,
    listingOf,
    setListing,
    auditOf,
    visibility,
    tryCheckout,
    hostWithListings,
    setRole,
  };
};

export type HostSuspensionTest = Awaited<
  ReturnType<typeof setupHostSuspension>
>;
