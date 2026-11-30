/**
 * `pnpm db:seed` (second step): demo photos for the seeded listings, through
 * the real upload path. Same guard as the data seed: explicit opt-in, never
 * production, local vybe* databases only.
 */
import { fileURLToPath } from "node:url";

import { assertSeedAllowed } from "@workspace/db/seed-guard";
import { logger } from "@workspace/shared/logger";

/* eslint-disable no-restricted-properties, turbo/no-undeclared-env-vars -- a dev script: the guard reads the raw environment. */
assertSeedAllowed({ env: process.env, databaseUrl: process.env.DATABASE_URL });

/*
 * The local driver defaults to `<cwd>/.vybe-uploads`. The web app serves
 * photos from `apps/web` (its cwd), so the seed writes there unless a folder
 * is configured.
 */
if (!process.env.UPLOADS_LOCAL_DIR?.trim()) {
  process.env.UPLOADS_LOCAL_DIR = fileURLToPath(
    new URL("../../../../apps/web/.vybe-uploads", import.meta.url),
  );
}
/* eslint-enable no-restricted-properties, turbo/no-undeclared-env-vars */

const { seedListingPhotos } = await import("../modules/uploads/seed-photos");
const { removeUploadObjects } = await import("../modules/uploads/service");
const { db } = await import("@workspace/db/server");
const { uploadObjectDeletion } = await import("@workspace/db/schema");

/** The previous seed's photos (queued by the data step's reset) leave storage first. */
const removePreviousPhotos = async () => {
  const queued = await db
    .select({ key: uploadObjectDeletion.key })
    .from(uploadObjectDeletion);
  return removeUploadObjects(queued.map((row) => row.key));
};

removePreviousPhotos()
  .then(async (removed) => ({ removed, ...(await seedListingPhotos()) }))
  .then((counts) => {
    logger.info("Vybe demo photos seeded", counts);
    process.exit(0);
  })
  .catch((error: unknown) => {
    logger.error(error);
    process.exit(1);
  });
