/**
 * Security pass — admin hardening (#70) and account deletion + data export
 * (#51, PDPL), against a REAL Postgres database and real Better Auth sessions.
 */
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  makeBooking,
  makeExperience,
  setupModeration,
  TIMEOUT,
} from "./helpers/moderation";

import type { ModerationContext, SignedInUser } from "./helpers/moderation";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const PASSWORD = "S3cure-Passw0rd!";
const HOUR = 60 * 60 * 1000;

let ctx: ModerationContext;
let app: Pick<Hono, "request">;

const call = (
  path: string,
  user: SignedInUser | null,
  init: { method?: string; json?: unknown } = {},
) =>
  app.request(`/api${path}`, {
    method: init.method ?? "GET",
    headers: {
      ...(user ? { cookie: user.cookie } : {}),
      ...(init.json ? { "content-type": "application/json" } : {}),
    },
    body: init.json ? JSON.stringify(init.json) : undefined,
  });

const countOf = async (rows: Promise<unknown[]>) => (await rows).length;

const codeOf = async (response: Response) =>
  ((await response.json()) as { code?: string }).code;

/** Moves every session of the user back in time (simulates an old sign-in). */
const ageSessions = (userId: string, ms: number) =>
  ctx.db
    .update(ctx.schema.session)
    .set({ createdAt: new Date(Date.now() - ms) })
    .where(ctx.eq(ctx.schema.session.userId, userId));

beforeAll(async () => {
  ctx = await setupModeration("secacct");

  const { userRouter } = await import("../modules/user/router");
  const { adminRouter } = await import("../modules/admin/router");
  const { moderationRouter } = await import("../modules/moderation/router");
  const { onError } = await import("../utils/on-error");
  const { localize } = await import("../middleware");

  app = new Hono<{ Variables: { locale: string } }>()
    .basePath("/api")
    .use(localize)
    .route("/user", userRouter)
    .route("/admin", adminRouter)
    .route("/moderation", moderationRouter)
    .onError(onError);
}, TIMEOUT);

afterAll(async () => {
  await ctx?.close();
});

describe("admin protection (#70)", () => {
  it(
    "refuses an admin without two-factor on every admin API",
    async () => {
      const admin = await ctx.signIn("no2fa@sec.local", "ADMIN");
      await ctx.db
        .update(ctx.schema.user)
        .set({ twoFactorEnabled: false })
        .where(ctx.eq(ctx.schema.user.id, admin.id));

      for (const path of ["/moderation/overview", "/admin/summary"]) {
        const response = await call(path, admin);
        expect(response.status).toBe(403);
        expect(await codeOf(response)).toBe(
          "shell:error.adminTwoFactorRequired",
        );
      }
    },
    TIMEOUT,
  );

  it(
    "admits an enrolled admin, but ends an admin session after 12 hours",
    async () => {
      const admin = await ctx.signIn("enrolled@sec.local", "ADMIN");
      expect((await call("/moderation/overview", admin)).status).toBe(200);

      await ageSessions(admin.id, 13 * HOUR);
      const expired = await call("/moderation/overview", admin);
      expect(expired.status).toBe(401);
      expect(await codeOf(expired)).toBe("shell:error.adminSessionExpired");
    },
    TIMEOUT,
  );

  it(
    "requires a recent sign-in for role grants, payout approval and IBAN reveal",
    async () => {
      const admin = await ctx.signIn("reauth@sec.local", "ADMIN");
      const target = await ctx.signIn("target@sec.local", "GUEST");
      await ageSessions(admin.id, 20 * 60 * 1000);

      const attempts = [
        () =>
          call(`/moderation/users/${target.id}/role`, admin, {
            method: "POST",
            json: { role: "HOST" },
          }),
        () =>
          call("/moderation/payouts/missing/reveal", admin, { method: "POST" }),
        () =>
          call("/moderation/payouts/missing/approve", admin, {
            method: "POST",
            json: { providerRef: "TRX-1" },
          }),
      ];
      for (const attempt of attempts) {
        const response = await attempt();
        expect(response.status).toBe(403);
        expect(await codeOf(response)).toBe("shell:error.reauthRequired");
      }

      /* A non-sensitive admin read still works on the same session. */
      expect((await call("/moderation/overview", admin)).status).toBe(200);

      await ageSessions(admin.id, 0);
      const granted = await call(`/moderation/users/${target.id}/role`, admin, {
        method: "POST",
        json: { role: "HOST" },
      });
      expect(granted.status).toBe(200);
    },
    TIMEOUT,
  );
});

describe("account deletion (#51)", () => {
  it(
    "is blocked, with reasons, while bookings, payouts or a balance need the account",
    async () => {
      const host = await ctx.signIn("busy-host@sec.local", "HOST");
      const guest = await ctx.signIn("busy-guest@sec.local", "GUEST");
      const listing = await makeExperience(ctx, host.id, {
        status: "APPROVED",
      });
      const booking = await makeBooking(ctx, {
        guestId: guest.id,
        experience: listing,
      });
      await ctx.db
        .update(ctx.schema.booking)
        .set({
          status: "CONFIRMED",
          startsAt: new Date(Date.now() + 48 * HOUR),
          endsAt: new Date(Date.now() + 50 * HOUR),
        })
        .where(ctx.eq(ctx.schema.booking.id, booking.id));
      await ctx.db.insert(ctx.schema.payout).values({
        hostId: host.id,
        amountHalalas: 5_000,
        operationKey: "busy-1",
      });
      await ctx.db.insert(ctx.schema.hostBalance).values({
        hostId: host.id,
        reservedHalalas: 5_000,
      });

      const guestBlockers = (await (
        await call("/user/deletion", guest)
      ).json()) as {
        blockers: string[];
      };
      expect(guestBlockers.blockers).toEqual(["upcomingBookings"]);

      const hostBlockers = (await (
        await call("/user/deletion", host)
      ).json()) as {
        blockers: string[];
      };
      expect(hostBlockers.blockers).toEqual([
        "hostedBookings",
        "pendingPayouts",
        "balance",
      ]);

      const refused = await call("/user/deletion", guest, {
        method: "POST",
        json: { password: PASSWORD },
      });
      expect(refused.status).toBe(409);
      expect(await codeOf(refused)).toBe(
        "auth:account.delete.blocked.upcomingBookings",
      );
    },
    TIMEOUT,
  );

  it(
    "needs the password, then anonymises the account in one go and keeps the history",
    async () => {
      const member = await ctx.signIn("leaving@sec.local", "HOST");
      const other = await ctx.signIn("other-host@sec.local", "HOST");
      const { db, schema, eq } = ctx;

      /* Personal data all over the schema… */
      await db
        .update(schema.user)
        .set({ bio: "My bio", city: "Riyadh", image: "avatars/x.png" })
        .where(eq(schema.user.id, member.id));
      await db.insert(schema.hostProfile).values({
        userId: member.id,
        displayName: "Leaving Host",
        city: "Riyadh",
        phone: "+966500000001",
      });
      await db.insert(schema.payoutDestination).values({
        hostId: member.id,
        holderName: "Leaving Host",
        ibanCiphertext: "cipher",
        ibanLast4: "1234",
      });
      const listing = await makeExperience(ctx, member.id, {
        status: "APPROVED",
      });
      const theirs = await makeExperience(ctx, other.id, {
        status: "APPROVED",
      });
      await db
        .insert(schema.favorite)
        .values({ userId: member.id, experienceId: theirs.id });
      await db
        .insert(schema.blockedUser)
        .values({ blockerId: member.id, blockedId: other.id });
      await db.insert(schema.upload).values({
        ownerId: member.id,
        key: "experiences/leaving-photo.webp",
        contentType: "image/webp",
        sizeBytes: 10,
        status: "ATTACHED",
      });
      /* …and history that must stay: a past booking with a review. */
      const past = await makeBooking(ctx, {
        guestId: member.id,
        experience: theirs,
      });
      await db.insert(schema.review).values({
        bookingId: past.id,
        experienceId: theirs.id,
        authorId: member.id,
        rating: 5,
        comment: "Great",
      });

      const noPassword = await call("/user/deletion", member, {
        method: "POST",
        json: {},
      });
      expect(noPassword.status).toBe(403);
      expect(await codeOf(noPassword)).toBe("shell:error.reauthRequired");

      const wrong = await call("/user/deletion", member, {
        method: "POST",
        json: { password: "not-my-password" },
      });
      expect(wrong.status).toBe(403);
      expect(await codeOf(wrong)).toBe("auth:account.reauth.invalidPassword");

      const deleted = await call("/user/deletion", member, {
        method: "POST",
        json: { password: PASSWORD },
      });
      expect(deleted.status).toBe(200);

      const row = await db.query.user.findFirst({
        where: (u, { eq }) => eq(u.id, member.id),
      });
      expect(row).toMatchObject({
        name: "",
        email: `deleted+${member.id.toLowerCase()}@deleted.vybe.invalid`,
        image: null,
        bio: null,
        city: null,
        role: "GUEST",
      });
      expect(row?.deletedAt).toBeInstanceOf(Date);

      expect(
        await countOf(
          db
            .select()
            .from(schema.session)
            .where(eq(schema.session.userId, member.id)),
        ),
      ).toBe(0);
      expect(
        await countOf(
          db
            .select()
            .from(schema.account)
            .where(eq(schema.account.userId, member.id)),
        ),
      ).toBe(0);
      expect(
        await countOf(
          db
            .select()
            .from(schema.hostProfile)
            .where(eq(schema.hostProfile.userId, member.id)),
        ),
      ).toBe(0);
      expect(
        await countOf(
          db
            .select()
            .from(schema.payoutDestination)
            .where(eq(schema.payoutDestination.hostId, member.id)),
        ),
      ).toBe(0);
      expect(
        await countOf(
          db
            .select()
            .from(schema.favorite)
            .where(eq(schema.favorite.userId, member.id)),
        ),
      ).toBe(0);
      expect(
        await countOf(
          db
            .select()
            .from(schema.blockedUser)
            .where(eq(schema.blockedUser.blockerId, member.id)),
        ),
      ).toBe(0);

      const [archived] = await db
        .select()
        .from(schema.experience)
        .where(eq(schema.experience.id, listing.id));
      expect(archived?.status).toBe("ARCHIVED");
      const [photo] = await db
        .select()
        .from(schema.upload)
        .where(eq(schema.upload.ownerId, member.id));
      expect(photo?.status).toBe("DELETED");

      /* History stays (RESTRICT FKs), the review now belongs to a nameless account. */
      expect(
        await countOf(
          db
            .select()
            .from(schema.booking)
            .where(eq(schema.booking.id, past.id)),
        ),
      ).toBe(1);
      expect(
        await countOf(
          db
            .select()
            .from(schema.review)
            .where(eq(schema.review.authorId, member.id)),
        ),
      ).toBe(1);

      /* The old cookie is dead, and the old email can no longer sign in. */
      expect((await call("/user/sessions", member)).status).toBe(401);
      const signIn = await ctx.auth.api.signInEmail({
        body: { email: "leaving@sec.local", password: PASSWORD },
        asResponse: true,
      });
      expect(signIn.status).toBe(401);
    },
    TIMEOUT,
  );

  it(
    "lets an admin delete a user from the user page, with an audit row",
    async () => {
      const admin = await ctx.signIn("deleter@sec.local", "ADMIN");
      const target = await ctx.signIn("to-delete@sec.local", "GUEST");
      const peer = await ctx.signIn("peer-admin@sec.local", "ADMIN");

      const deleted = await call(
        `/moderation/users/${target.id}/delete`,
        admin,
        {
          method: "POST",
          json: { reason: "PDPL request #42" },
        },
      );
      expect(deleted.status).toBe(200);

      const audit = await ctx.db
        .select()
        .from(ctx.schema.adminAuditLog)
        .where(ctx.eq(ctx.schema.adminAuditLog.targetId, target.id));
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        action: "user.delete",
        actorId: admin.id,
      });

      /* Admin accounts are never deleted directly (demote first). */
      const refused = await call(`/moderation/users/${peer.id}/delete`, admin, {
        method: "POST",
        json: { reason: "PDPL request #43" },
      });
      expect(refused.status).toBe(409);
      expect(await codeOf(refused)).toBe("auth:account.delete.blocked.admin");
    },
    TIMEOUT,
  );
});

describe("data export (#51)", () => {
  it(
    "returns only the caller's own data, after the password, three times a day",
    async () => {
      const me = await ctx.signIn("exporter@sec.local", "GUEST");
      const them = await ctx.signIn("them@sec.local", "GUEST");
      const [first, second] = [me.id, them.id].sort();
      const [thread] = await ctx.db
        .insert(ctx.schema.conversation)
        .values({ userAId: first ?? "", userBId: second ?? "" })
        .returning();
      await ctx.db.insert(ctx.schema.message).values([
        { conversationId: thread?.id ?? "", senderId: me.id, body: "my words" },
        {
          conversationId: thread?.id ?? "",
          senderId: them.id,
          body: "their words",
        },
      ]);

      expect(
        (await call("/user/export", me, { method: "POST", json: {} })).status,
      ).toBe(403);

      const exported = await call("/user/export", me, {
        method: "POST",
        json: { password: PASSWORD },
      });
      expect(exported.status).toBe(200);
      expect(exported.headers.get("content-disposition")).toMatch(
        /attachment; filename="vybe-data-/,
      );
      const data = (await exported.json()) as {
        profile: { email: string };
        messagesSent: { body: string }[];
      };
      expect(data.profile.email).toBe("exporter@sec.local");
      expect(data.messagesSent.map((m) => m.body)).toEqual(["my words"]);
      expect(JSON.stringify(data)).not.toContain("their words");
      expect(JSON.stringify(data)).not.toContain("them@sec.local");

      for (let i = 0; i < 2; i += 1) {
        expect(
          (
            await call("/user/export", me, {
              method: "POST",
              json: { password: PASSWORD },
            })
          ).status,
        ).toBe(200);
      }
      expect(
        (
          await call("/user/export", me, {
            method: "POST",
            json: { password: PASSWORD },
          })
        ).status,
      ).toBe(429);
    },
    TIMEOUT,
  );
});
