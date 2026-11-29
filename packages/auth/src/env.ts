import { defineEnv } from "envin";
import * as z from "zod";

import { envConfig, NodeEnv } from "@workspace/shared/constants";

import type { Preset } from "envin/types";

export const preset = {
  id: "auth",
  server: {
    BETTER_AUTH_SECRET: z.string(),

    APPLE_CLIENT_ID: z.string().optional().default(""),
    APPLE_CLIENT_SECRET: z.string().optional().default(""),
    APPLE_APP_BUNDLE_IDENTIFIER: z.string().optional().default(""),
    GOOGLE_CLIENT_ID: z.string().optional().default(""),
    GOOGLE_CLIENT_SECRET: z.string().optional().default(""),

    SEED_PASSWORD: z.string().optional().default("Pa$$w0rd"),

    /**
     * Which proxy header carries the real client IP. Unset = trust no header
     * (per-IP limits are then skipped, never shared). `vercel` → `x-real-ip`,
     * `cloudflare` → `cf-connecting-ip`, or a header name set by YOUR proxy
     * (for `x-forwarded-for` the right-most entry is used).
     */
    TRUST_PROXY: z.string().optional(),
    /**
     * Have I Been Pwned k-anonymity check on new passwords: "1" on, "0" off.
     * Unset = on in production only (it calls api.pwnedpasswords.com).
     */
    PASSWORD_BREACH_CHECK: z.enum(["0", "1"]).optional(),
  },
} as const satisfies Preset;

export const env = defineEnv({
  ...envConfig,
  ...preset,
  shared: {
    NODE_ENV: z.enum(NodeEnv).default(NodeEnv.DEVELOPMENT),
  },
});
