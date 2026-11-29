import { defineEnv } from "envin";
import * as z from "zod";

import { envConfig, NodeEnv } from "@workspace/shared/constants";

import type { Preset } from "envin/types";

export const preset = {
  id: "payments",
  server: {
    /** Moyasar secret key (sk_test_… / sk_live_…). Absent → fake provider (non-production only). */
    MOYASAR_SECRET_KEY: z.string().optional(),
    /** Secret token configured on the Moyasar webhook; every event must carry it. */
    MOYASAR_WEBHOOK_SECRET: z.string().optional(),
    /** Override for the Moyasar API base URL (defaults to https://api.moyasar.com/v1). */
    MOYASAR_API_URL: z.url().optional(),
    /** "1" lets a production build on localhost use the fake provider (local walk-throughs only). */
    PAYMENTS_ALLOW_FAKE: z.string().optional(),
    /** Shared secret for cron routes (e.g. POST /api/bookings/cron/expire-holds). */
    CRON_SECRET: z.string().optional(),
    /** Public app URL — builds the provider return / webhook URLs. */
    URL: z.url().optional(),
    NEXT_PUBLIC_URL: z.url().optional(),
  },
} as const satisfies Preset;

export const env = defineEnv({
  ...envConfig,
  ...preset,
  shared: {
    NODE_ENV: z.enum(NodeEnv).default(NodeEnv.DEVELOPMENT),
  },
  env: {
    ...process.env,
  },
});
