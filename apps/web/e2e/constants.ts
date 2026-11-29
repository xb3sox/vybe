import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const e2eUser = {
  /* Demo guest created by `pnpm db:seed`. */
  email: process.env.E2E_USER_EMAIL ?? "guest@vybe.test",
  password:
    process.env.E2E_USER_PASSWORD ?? process.env.SEED_PASSWORD ?? "Pa$$w0rd",
};

export const authStatePath = path.resolve(
  __dirname,
  ".playwright/auth/user.json",
);

export const mailpitUrl = process.env.MAILPIT_URL ?? "http://localhost:8025";
