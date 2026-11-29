import { mkdirSync } from "node:fs";
import path from "node:path";

import { authStatePath, mailpitUrl } from "../constants";

const authDir = path.dirname(authStatePath);

/**
 * The suite needs a migrated, seeded database and a running app: `pnpm db:migrate && pnpm db:seed`,
 * then start the production build with `NODE_ENV=test` (fake payment provider). The seed wipes the
 * database, so it is never run from here. Fail fast with a clear reason when Mailpit is missing.
 */
export default async () => {
  mkdirSync(authDir, { recursive: true });

  const response = await fetch(`${mailpitUrl}/api/v1/info`).catch(() => null);
  if (!response?.ok) {
    throw new Error(
      `Mailpit is not reachable at ${mailpitUrl}. Start it with \`pnpm services:start\` (or set MAILPIT_URL).`,
    );
  }
};
