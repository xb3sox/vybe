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

/**
 * Auth calls that switch the visitor between guest and member, after which the server-rendered
 * shell is out of date. Only those: refreshing after in-session calls (2FA enrolment, session
 * lists) would reset open dialogs on the account pages. The 2FA sign-in step announces itself
 * (`form/two-factor/*`), since the same verify endpoints also serve enrolment.
 */
const SIGNED_IN_STATE_PATH =
  /\/api\/auth\/(sign-in|sign-up|sign-out|delete-user|magic-link\/verify|passkey\/verify-authentication)/;

export const authClient = createAuthClient({
  fetchOptions: {
    headers: {
      "x-client-platform": `${Platform.WEB}-${ExecutionSide.CLIENT}`,
    },
    throw: true,
    /* Tells the shell (this tab and others) to re-read the session, see `session-signal.ts`. */
    onSuccess: (context) => {
      if (SIGNED_IN_STATE_PATH.test(String(context.request.url))) {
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
