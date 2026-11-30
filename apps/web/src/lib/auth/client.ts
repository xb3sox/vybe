import { ac, roles } from "@workspace/auth";
import {
  createAuthClient,
  passkeyClient,
  lastLoginMethodClient,
  oneTapClient,
  anonymousClient,
  emailOTPClient,
  magicLinkClient,
  twoFactorClient,
  adminClient,
  organizationClient,
  inferAdditionalFields,
} from "@workspace/auth/client/web";
import { ExecutionSide, Platform } from "@workspace/shared/constants";

import { announceSessionChange } from "~/modules/common/session-signal";

import envConfig from "../../../env.config";

import type { auth } from "@workspace/auth/server";

/** Auth calls after which the server-rendered shell (guest or member) is out of date. */
const SESSION_CHANGING_PATH =
  /\/(sign-in|sign-up|sign-out|two-factor\/verify|verify-email|magic-link\/verify|email-otp\/verify|passkey\/verify-authentication|revoke-session|revoke-other-sessions|delete-user)/;

export const authClient = createAuthClient({
  fetchOptions: {
    headers: {
      "x-client-platform": `${Platform.WEB}-${ExecutionSide.CLIENT}`,
    },
    throw: true,
    /* Tells the shell (this tab and others) to re-read the session, see `session-signal.ts`. */
    onSuccess: (context) => {
      if (SESSION_CHANGING_PATH.test(String(context.request.url))) {
        announceSessionChange();
      }
    },
  },
  plugins: [
    anonymousClient(),
    emailOTPClient(),
    magicLinkClient(),
    twoFactorClient(),
    adminClient(),
    organizationClient({
      ac,
      roles,
    }),
    passkeyClient(),
    lastLoginMethodClient(),
    oneTapClient({
      clientId: envConfig.NEXT_PUBLIC_GOOGLE_ONE_TAP_CLIENT_ID,
    }),
    inferAdditionalFields<typeof auth>(),
  ],
});

export type Session = typeof authClient.$Infer.Session;
