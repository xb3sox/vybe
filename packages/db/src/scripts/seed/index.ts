import { hashPassword } from "better-auth/crypto";
import { eq, inArray, sql } from "drizzle-orm";

import {
  BPS_DENOMINATOR,
  DEFAULT_COUNTRY,
  DEFAULT_TIMEZONE,
  ExperienceStatus,
  HALALAS_PER_UNIT,
  HOST_SHARE_BPS,
} from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import * as schema from "../../schema";
import { db } from "../../server";
import { seedBookings } from "./bookings";
import { communities } from "./communities";
import { experiencesEastAndGulf } from "./experiences-gulf";
import { experiencesKsaWest } from "./experiences-ksa";
import { assertSeedAllowed } from "./guard";
import { isSeedUserKey, seedUsers } from "./users";

import type { SeedExperience } from "./types";

/** Kit default (see `@workspace/auth` env). Dev-only: see `assertSeedAllowed` for when the seeder runs. */
const DEFAULT_SEED_PASSWORD = "Pa$$w0rd";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Fixed UTC offsets of the seeded zones (none observe DST). */
const UTC_OFFSET_HOURS: Record<string, number> = {
  "Asia/Riyadh": 3,
  "Asia/Qatar": 3,
  "Asia/Dubai": 4,
};
/** One past session (for completed bookings + reviews) and six upcoming ones. */
const SLOT_DAY_OFFSETS = [-10, 2, 4, 7, 9, 12, 16];

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const localStart = (dayOffset: number, hour: number, timezone: string) => {
  const date = new Date(Date.now() + dayOffset * DAY_MS);
  date.setUTCHours(hour - (UTC_OFFSET_HOURS[timezone] ?? 3), 0, 0, 0);
  return date;
};

const resetVybeData = async (tx: Tx) => {
  /* TRUNCATE bypasses the money_movement row trigger on purpose (dev reset). */
  await tx.execute(sql`
    TRUNCATE TABLE
      money_movement, payment, payout, host_balance, idempotency_key,
      review, reminder, booking, availability_slot, favorite,
      post_like, community_post, community_membership, community,
      message, conversation, blocked_user, notification,
      report, upload, admin_audit_log, experience
    RESTART IDENTITY CASCADE
  `);
  await tx.delete(schema.user).where(
    inArray(
      schema.user.email,
      Object.values(seedUsers).map((u) => u.email),
    ),
  );
};

const insertUsers = async (tx: Tx) => {
  // eslint-disable-next-line no-restricted-properties, turbo/no-undeclared-env-vars
  const password = process.env.SEED_PASSWORD ?? DEFAULT_SEED_PASSWORD;
  const passwordHash = await hashPassword(password);
  const users = Object.values(seedUsers);

  await tx.insert(schema.user).values(
    users.map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role,
      accountType: u.accountType,
      city: u.city,
      locale: u.locale,
      bio: u.bio,
      emailVerified: true,
    })),
  );
  await tx.insert(schema.account).values(
    users.map((u) => ({
      id: `${u.id}_credential`,
      accountId: u.id,
      providerId: "credential",
      userId: u.id,
      password: passwordHash,
      updatedAt: new Date(),
    })),
  );
};

const insertExperiences = async (tx: Tx, items: SeedExperience[]) => {
  const now = new Date();
  const rows = await tx
    .insert(schema.experience)
    .values(
      items.map((e, index) => ({
        hostId:
          e.host === "riyadh"
            ? seedUsers.hostRiyadh.id
            : seedUsers.hostJeddah.id,
        slug: e.slug,
        titleAr: e.ar.title,
        titleEn: e.en.title,
        taglineAr: e.ar.tagline,
        taglineEn: e.en.tagline,
        descriptionAr: e.ar.description,
        descriptionEn: e.en.description,
        highlightsAr: e.ar.highlights,
        highlightsEn: e.en.highlights,
        includedAr: e.ar.included,
        includedEn: e.en.included,
        category: e.category,
        audience: e.audience,
        languages: ["ar", "en"],
        city: e.city,
        district: e.district,
        country: e.country ?? DEFAULT_COUNTRY,
        timezone: e.timezone ?? DEFAULT_TIMEZONE,
        priceHalalas: e.priceSar * HALALAS_PER_UNIT,
        durationMinutes: e.durationMinutes,
        maxGuests: e.maxGuests,
        featured: e.featured ?? false,
        popularity: items.length - index,
        /* No remote image URLs: the UI renders a designed placeholder. */
        images: [],
        status: ExperienceStatus.APPROVED,
        publishedAt: now,
      })),
    )
    .returning();

  const slots = await tx
    .insert(schema.availabilitySlot)
    .values(
      rows.flatMap((row) => {
        const source = items.find((e) => e.slug === row.slug);

        return SLOT_DAY_OFFSETS.map((dayOffset) => {
          const startsAt = localStart(
            dayOffset,
            source?.hour ?? 16,
            row.timezone,
          );

          return {
            experienceId: row.id,
            startsAt,
            endsAt: new Date(startsAt.getTime() + row.durationMinutes * 60_000),
            capacity: row.maxGuests,
            seatsLeft: row.maxGuests,
          };
        });
      }),
    )
    .returning();

  return { experiences: rows, slots };
};

const insertCommunities = async (
  tx: Tx,
  experiences: (typeof schema.experience.$inferSelect)[],
) => {
  const memberIds = Object.values(seedUsers)
    .filter((u) => u.id !== seedUsers.admin.id)
    .map((u) => u.id);

  for (const item of communities) {
    const [row] = await tx
      .insert(schema.community)
      .values({
        slug: item.slug,
        icon: item.icon,
        city: item.city,
        tags: item.tags,
        nameAr: item.ar.name,
        nameEn: item.en.name,
        descriptionAr: item.ar.description,
        descriptionEn: item.en.description,
        memberCount: memberIds.length,
        createdById: seedUsers.admin.id,
      })
      .returning();

    if (!row) continue;

    await tx
      .insert(schema.communityMembership)
      .values(memberIds.map((userId) => ({ userId, communityId: row.id })));

    const posts = await tx
      .insert(schema.communityPost)
      .values(
        item.posts.map((post, index) => ({
          communityId: row.id,
          authorId: isSeedUserKey(post.author)
            ? seedUsers[post.author].id
            : seedUsers.guest.id,
          body: post.body,
          experienceId:
            experiences.find((e) => e.slug === post.experienceSlug)?.id ?? null,
          likeCount: 1,
          createdAt: new Date(Date.now() - (index + 1) * DAY_MS),
        })),
      )
      .returning();

    await tx.insert(schema.postLike).values(
      posts.map((post) => ({
        postId: post.id,
        userId:
          post.authorId === seedUsers.guest.id
            ? seedUsers.sara.id
            : seedUsers.guest.id,
      })),
    );
  }
};

const insertHostBalances = async (tx: Tx) => {
  for (const hostId of [seedUsers.hostRiyadh.id, seedUsers.hostJeddah.id]) {
    const [row] = await tx
      .select({
        total: sql<number>`coalesce(sum(${schema.booking.totalHalalas}), 0)::int`,
      })
      .from(schema.booking)
      .where(
        sql`${schema.booking.hostId} = ${hostId} AND ${schema.booking.status} = 'COMPLETED'`,
      );

    await tx.insert(schema.hostBalance).values({
      hostId,
      availableHalalas: Math.round(
        ((row?.total ?? 0) * HOST_SHARE_BPS) / BPS_DENOMINATOR,
      ),
    });
  }
};

async function main() {
  /* Before ANY write: explicit opt-in, never production, local vybe* databases only. */
  // eslint-disable-next-line no-restricted-properties
  assertSeedAllowed({
    env: process.env,
    databaseUrl: process.env.DATABASE_URL,
  });

  const counts = await db.transaction(async (tx) => {
    await resetVybeData(tx);
    await insertUsers(tx);

    const { experiences, slots } = await insertExperiences(tx, [
      ...experiencesKsaWest,
      ...experiencesEastAndGulf,
    ]);
    const bookings = await seedBookings(tx, { experiences, slots });
    await insertHostBalances(tx);
    await insertCommunities(tx, experiences);

    await tx.insert(schema.favorite).values(
      experiences
        .filter((e) => e.featured)
        .slice(0, 3)
        .map((e) => ({ userId: seedUsers.guest.id, experienceId: e.id })),
    );

    const [users] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.user)
      .where(eq(schema.user.emailVerified, true));

    return {
      users: users?.count ?? 0,
      experiences: experiences.length,
      slots: slots.length,
      bookings,
      communities: communities.length,
    };
  });

  logger.info("Vybe demo data seeded", counts);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error(error);
    process.exit(1);
  });
