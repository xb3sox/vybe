import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { expo } from "@better-auth/expo";
import { i18n, locales, TranslationDictionary } from "@better-auth/i18n";
import { passkey } from "@better-auth/passkey";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { betterAuth } from "better-auth/minimal";
import { nextCookies } from "better-auth/next-js";
import {
  anonymous,
  emailOTP,
  magicLink,
  twoFactor,
  haveIBeenPwned,
  organization,
  admin,
  oneTap,
  lastLoginMethod,
} from "better-auth/plugins";

import { sql } from "@workspace/db";
import * as schema from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { EmailTemplate } from "@workspace/email";
import { sendEmail } from "@workspace/email/server";
import { config, Locale } from "@workspace/i18n";
import { getLocaleFromRequest } from "@workspace/i18n/server";
import { AccountType, NodeEnv, UserRole } from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { env } from "./env";
import { hooks } from "./hooks";
import { trustedIpHeader } from "./lib/client-ip";
import { syncSubscriptionSeats } from "./lib/server";
import { getUrl, trustedOrigins } from "./lib/utils";
import { ac, platformAc, platformRoles, roles } from "./rbac";
import { AuthProvider, SocialProvider, VerificationType } from "./types";

/**
 * Kit endpoints Vybe does not expose. The plugins stay installed (their
 * tables and client types are part of the kit); the endpoints are refused.
 */
const DISABLED_PATH_PREFIXES = [
  "/sign-in/anonymous",
  "/sign-in/magic-link",
  "/magic-link",
  "/sign-in/email-otp",
  "/email-otp",
  "/one-tap",
  "/organization/create",
  /*
   * Hard deletion conflicts with financial history (bookings/payments are
   * ON DELETE RESTRICT). TODO(tombstone): replace with one atomic operation that
   * anonymizes the user, sets `deletedAt` and revokes every session.
   */
  "/delete-user",
  "/admin/remove-user",
  /* Admin suspensions go through the audited `/api/admin/users/:id/{ban,unban}`. */
  "/admin/ban-user",
  "/admin/unban-user",
  /*
   * The rest of the admin plugin's mutations write no `admin_audit_log` row, so they are
   * refused: roles, sessions and suspensions go through the audited `/api/moderation/*` and
   * `/api/admin/users/*` routes; password set, name edit, user creation and impersonation
   * have no audited replacement yet.
   */
  "/admin/set-role",
  "/admin/create-user",
  "/admin/update-user",
  "/admin/set-user-password",
  "/admin/revoke-user-session",
  "/admin/impersonate-user",
];

/** A social provider is ON only when both of its keys are present. */
const socialProviders = {
  ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? {
        [SocialProvider.GOOGLE]: {
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
        },
      }
    : {}),
  ...(env.APPLE_CLIENT_ID && env.APPLE_CLIENT_SECRET
    ? {
        [SocialProvider.APPLE]: {
          clientId: env.APPLE_CLIENT_ID,
          clientSecret: env.APPLE_CLIENT_SECRET,
          appBundleIdentifier: env.APPLE_APP_BUNDLE_IDENTIFIER,
        },
      }
    : {}),
};

export const enabledSocialProviders = Object.keys(
  socialProviders,
) as SocialProvider[];

export const auth = betterAuth({
  appName: "Vybe",
  session: {
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60, // 5 minutes
    },
  },
  user: {
    /* Must mirror the Vybe columns on `user` in @workspace/db/schema/auth.ts. */
    additionalFields: {
      accountType: {
        type: "string",
        input: false,
        defaultValue: AccountType.INDIVIDUAL,
      },
      bio: { type: "string", required: false },
      city: { type: "string", required: false },
      locale: { type: "string", required: false, defaultValue: "ar" },
      hostRevokedByAdmin: {
        type: "boolean",
        input: false,
        defaultValue: false,
      },
      deletedAt: { type: "date", required: false, input: false },
    },
    deleteUser: {
      /* Disabled until the tombstone flow exists (see DISABLED_PATH_PREFIXES). */
      enabled: false,
      sendDeleteAccountVerification: async ({ user, url }, request) =>
        sendEmail({
          to: user.email,
          template: EmailTemplate.DELETE_ACCOUNT,
          locale: getLocaleFromRequest(request),
          variables: {
            url: getUrl({
              request,
              url,
              type: VerificationType.DELETE_ACCOUNT,
            }).toString(),
          },
        }),
    },
    changeEmail: {
      enabled: true,
      updateEmailWithoutVerification: false,
      sendChangeEmailConfirmation: async ({ user, newEmail, url }, request) =>
        sendEmail({
          to: user.email,
          template: EmailTemplate.CHANGE_EMAIL,
          locale: getLocaleFromRequest(request),
          variables: {
            url: getUrl({
              request,
              url,
              type: VerificationType.CONFIRM_EMAIL,
            }).toString(),
            newEmail,
          },
        }),
    },
  },
  trustedOrigins,
  emailAndPassword: {
    enabled: true,
    /* NIST 800-63B: 8+ characters plus a breached-password check (haveIBeenPwned below). */
    minPasswordLength: 8,
    maxPasswordLength: 128,
    requireEmailVerification: true,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }, request) =>
      sendEmail({
        to: user.email,
        template: EmailTemplate.RESET_PASSWORD,
        locale: getLocaleFromRequest(request),
        variables: {
          url,
        },
      }),
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    /* Emails slice (jobs): a one-time welcome through the outbox (deduped per user). Never blocks verification. */
    afterEmailVerification: async (verified) => {
      try {
        await db
          .insert(schema.emailOutbox)
          .values({
            userId: verified.id,
            template: EmailTemplate.WELCOME,
            locale: sql`coalesce((select ${schema.user.locale} from ${schema.user} where ${schema.user.id} = ${verified.id}), 'ar')`,
            data: {},
            dedupeKey: `welcome:${verified.id}`,
          })
          .onConflictDoNothing({ target: schema.emailOutbox.dedupeKey });
      } catch (error) {
        logger.error(error, "could not queue the welcome email");
      }
    },
    sendVerificationEmail: async ({ user, url }, request) =>
      sendEmail({
        to: user.email,
        template: EmailTemplate.CONFIRM_EMAIL,
        locale: getLocaleFromRequest(request),
        variables: {
          url: getUrl({
            request,
            url,
            type: VerificationType.CONFIRM_EMAIL,
          }).toString(),
        },
      }),
  },
  database: drizzleAdapter(db, {
    provider: "pg",
    schema,
  }),
  databaseHooks: {
    user: hooks.user,
    session: {
      create: {
        /* A tombstoned (deleted) account can never hold a session. Bans are enforced by the admin plugin. */
        before: async (session) => {
          const owner = await db.query.user.findFirst({
            columns: { deletedAt: true },
            where: (user, { eq }) => eq(user.id, session.userId),
          });

          if (owner?.deletedAt) {
            return false;
          }
        },
      },
    },
  },
  rateLimit: {
    /*
     * OFF on purpose: `/api/auth/*` is limited by the API's own Postgres limiter
     * (`packages/api/src/rate-limits.ts`), which keys on a TRUSTED client IP and,
     * separately, on the account. Better Auth's limiter would key on a spoofable
     * X-Forwarded-For and count every request a second time.
     */
    enabled: false,
    storage: "database",
    modelName: "rateLimit",
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (
        DISABLED_PATH_PREFIXES.some((prefix) => ctx.path.startsWith(prefix))
      ) {
        throw new APIError("NOT_FOUND");
      }

      /* A password change always signs out every OTHER session (the client cannot opt out). */
      if (ctx.path === "/change-password" && ctx.body) {
        return {
          context: { body: { ...ctx.body, revokeOtherSessions: true } },
        };
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/organization/leave") {
        return;
      }

      const organizationId = ctx.body?.organizationId;
      if (typeof organizationId === "string") {
        await syncSubscriptionSeats(organizationId);
      }
    }),
  },
  plugins: [
    i18n({
      detection: ["cookie", "header"],
      translations: {
        ar: locales.ar,
        en: locales.en,
      } satisfies Record<Locale, TranslationDictionary>,
      localeCookie: config.cookie,
      defaultLocale: config.defaultLocale,
    }),
    magicLink({
      sendMagicLink: async ({ email, url }, ctx) =>
        sendEmail({
          to: email,
          template: EmailTemplate.MAGIC_LINK,
          locale: getLocaleFromRequest(ctx?.request),
          variables: {
            url: getUrl({
              request: ctx?.request,
              url,
              type: VerificationType.MAGIC_LINK,
            }).toString(),
          },
        }),
    }),
    emailOTP({
      async sendVerificationOTP({ email, otp, type }, ctx) {
        if (type !== "sign-in") {
          /* Handle other types if you want to use OTP verification
          for other purposes (e.g. change email, delete account, etc.) */
          return;
        }

        return sendEmail({
          to: email,
          template: EmailTemplate.SIGN_IN_OTP,
          locale: getLocaleFromRequest(ctx?.request),
          variables: { otp, url: getUrl({ request: ctx?.request }).toString() },
        });
      },
    }),
    passkey(),
    /* TOTP + backup codes. Required for admins (see `requireAdminSecurity` in the API). */
    twoFactor({ issuer: "Vybe", trustDeviceMaxAge: 7 * 24 * 60 * 60 }),
    /* k-anonymity: only 5 hex chars of the SHA-1 leave the server. */
    haveIBeenPwned({
      enabled:
        env.PASSWORD_BREACH_CHECK === undefined
          ? env.NODE_ENV === NodeEnv.PRODUCTION
          : env.PASSWORD_BREACH_CHECK === "1",
    }),
    anonymous({
      emailDomainName: "turbostarter.dev",
    }),
    admin({
      defaultRole: UserRole.GUEST,
      adminRoles: [UserRole.ADMIN],
      ac: platformAc,
      roles: platformRoles,
    }),
    organization({
      allowUserToCreateOrganization: false,
      requireEmailVerificationOnInvitation: true,
      sendInvitationEmail: async (
        { invitation, inviter, organization },
        request,
      ) => {
        const url = getUrl({
          request,
        });
        url.searchParams.set("invitationId", invitation.id);
        url.searchParams.set("email", invitation.email);

        return sendEmail({
          to: invitation.email,
          template: EmailTemplate.ORGANIZATION_INVITATION,
          locale: getLocaleFromRequest(request),
          variables: {
            url: url.toString(),
            inviter: inviter.user.name,
            organization: organization.name,
          },
        });
      },
      ac,
      roles,
      organizationHooks: hooks.organization,
    }),
    lastLoginMethod({
      customResolveMethod: (ctx) => {
        switch (ctx.path) {
          case "/magic-link/verify":
            return AuthProvider.MAGIC_LINK;
          case "/passkey/verify-authentication":
            return AuthProvider.PASSKEY;
          case "/sign-in/email-otp":
            return AuthProvider.EMAIL_OTP;
          default:
            return null;
        }
      },
    }),
    oneTap(),
    expo(),
    nextCookies(),
  ],
  socialProviders,
  advanced: {
    cookiePrefix: "vybe",
    /* HttpOnly + SameSite=Lax are Better Auth defaults; Secure (+ `__Secure-` prefix) in production. */
    useSecureCookies: env.NODE_ENV === NodeEnv.PRODUCTION,
    /*
     * Origin + callbackURL/redirectTo checks ON everywhere. Better Auth turns them
     * off under NODE_ENV=test by default; tests must exercise the production rules.
     */
    disableOriginCheck: false,
    /* Session IP: the same single trusted header as the rate limiter, never a spoofable default. */
    ipAddress: trustedIpHeader()
      ? { ipAddressHeaders: [trustedIpHeader() ?? ""] }
      : { disableIpTracking: true },
    database: {
      joins: true,
    },
    cookies: {
      state: {
        attributes: {
          sameSite: "none",
          secure: true,
        },
      },
    },
  },
  logger: {
    log: (level, ...args) => logger[level](...args),
  },
});

export type AuthErrorCode = keyof typeof auth.$ERROR_CODES;
export type Session = typeof auth.$Infer.Session;
export type User = Session["user"];
export type Invitation = typeof auth.$Infer.Invitation;
export type Organization = typeof auth.$Infer.Organization;
export type ActiveOrganization = typeof auth.$Infer.ActiveOrganization;
export type Member = typeof auth.$Infer.Member;
export type Permissions = NonNullable<
  NonNullable<
    Parameters<typeof auth.api.hasPermission>[0]
  >["body"]["permissions"]
>;

export * from "./hooks";
export * from "./lib/server";
