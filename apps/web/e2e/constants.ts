import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Every seeded account shares this password (`SEED_PASSWORD`, see `packages/db/src/scripts/seed`). */
export const seedPassword = process.env.SEED_PASSWORD ?? "Pa$$w0rd";

export const e2eUser = {
  /* Demo guest created by `pnpm db:seed`. */
  email: process.env.E2E_USER_EMAIL ?? "guest@vybe.test",
  password: process.env.E2E_USER_PASSWORD ?? seedPassword,
};

/** Demo accounts created by `pnpm db:seed`. */
export const seeded = {
  guest: { email: "guest@vybe.test", password: seedPassword },
  host: { email: "host.riyadh@vybe.test", password: seedPassword },
  admin: { email: "admin@vybe.test", password: seedPassword },
} as const;

/** Password for accounts the tests create through the sign-up form. */
export const newUserPassword = "Vybe-e2e-Pass-2026!";

export const authStatePath = path.resolve(
  __dirname,
  ".playwright/auth/user.json",
);

export const mailpitUrl = process.env.MAILPIT_URL ?? "http://localhost:8025";
