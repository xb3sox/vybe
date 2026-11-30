import { i18nRouter } from "next-i18n-router";
import { NextRequest } from "next/server";

import { config as i18nConfig } from "@workspace/i18n";
import { getLocaleFromRequest } from "@workspace/i18n/server";

import { appConfig } from "~/config/app";
import {
  analyticsOrigins,
  buildCsp,
  createNonce,
  reportingEndpoints,
  storageOrigins,
} from "~/lib/csp";

import env from "../env.config";

const CSP_HEADER = "Content-Security-Policy";
const CSP_REPORT_ONLY_HEADER = "Content-Security-Policy-Report-Only";

/**
 * Document responses: locale routing + a per-request CSP nonce. The policy is
 * put on the REQUEST headers (Next.js reads the nonce from there and stamps it
 * on every script it renders; `i18nRouter` forwards request headers) and is
 * mirrored on the response for the browser. `CSP_REPORT_ONLY=true` sends the
 * response header as report-only for a safe rollout.
 */
export const proxy = (request: NextRequest) => {
  const nonce = createNonce();
  const csp = buildCsp({
    nonce,
    isDev: env.NODE_ENV === "development",
    imageOrigins: storageOrigins(env.S3_ENDPOINT, env.S3_BUCKET),
    connectOrigins: analyticsOrigins(
      env.NEXT_PUBLIC_POSTHOG_HOST,
      env.NEXT_PUBLIC_POSTHOG_KEY,
    ),
    /* Only when the site is served over https: on a local http build it would break every fetch. */
    upgradeInsecureRequests: env.NEXT_PUBLIC_URL.startsWith("https://"),
  });

  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set(CSP_HEADER, csp);

  const response = i18nRouter(new NextRequest(request, { headers }), {
    locales: i18nConfig.locales,
    defaultLocale:
      appConfig.locale || env.DEFAULT_LOCALE || i18nConfig.defaultLocale,
    localeCookie: i18nConfig.cookie,
    localeDetector: getLocaleFromRequest,
  });

  response.headers.set(
    env.CSP_REPORT_ONLY ? CSP_REPORT_ONLY_HEADER : CSP_HEADER,
    csp,
  );
  /* The `report-to` group in the policy (violations → POST /api/csp-report). */
  response.headers.set(
    "Reporting-Endpoints",
    reportingEndpoints(env.NEXT_PUBLIC_URL),
  );
  return response;
};

export const config = {
  matcher: "/((?!api|static|.*\\..*|_next).*)",
  unstable_allowDynamic: ["**/node_modules/lodash*/**/*.js"],
};
