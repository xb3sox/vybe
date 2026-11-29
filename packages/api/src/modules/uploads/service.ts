/**
 * Uploads: every object has an owner row. A new photo is PENDING until a
 * listing references it (ATTACHED); a removed photo is DELETED and its bytes
 * are removed from storage. PENDING rows nobody attached expire (cron).
 *
 * Other slices: call `syncAttachedUploads` inside your own transaction when a
 * record's image keys change, then `removeUploadObjects` after it commits.
 */
import { randomBytes } from "node:crypto";

import { and, count, eq, inArray, lt, ne } from "@workspace/db";
import { upload } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { HttpStatusCode, UploadStatus } from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { processImage, uploadError } from "./image";
import { getObjectStore, isStorageKey } from "./storage";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A host may hold this many photos that no listing uses yet. */
export const MAX_PENDING_UPLOADS = 24;
/** Unattached uploads are removed after this long. */
export const PENDING_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;

export const UploadFolder = {
  LISTINGS: "listings",
} as const;
export type UploadFolder = (typeof UploadFolder)[keyof typeof UploadFolder];

const newKey = (folder: UploadFolder) =>
  `${folder}/${randomBytes(18).toString("base64url")}.webp`;

/** Validates, re-encodes (no EXIF/GPS) and stores one photo for its owner. */
export const createUpload = async (input: {
  ownerId: string;
  bytes: Buffer;
  folder?: UploadFolder;
}) => {
  const [pending] = await db
    .select({ total: count() })
    .from(upload)
    .where(
      and(
        eq(upload.ownerId, input.ownerId),
        eq(upload.status, UploadStatus.PENDING),
      ),
    );
  if ((pending?.total ?? 0) >= MAX_PENDING_UPLOADS) {
    throw uploadError("uploadLimit", HttpStatusCode.TOO_MANY_REQUESTS);
  }

  const image = await processImage(input.bytes);
  const key = newKey(input.folder ?? UploadFolder.LISTINGS);
  const store = getObjectStore();
  await store.put(key, image.body, image.contentType);

  try {
    const [row] = await db
      .insert(upload)
      .values({
        ownerId: input.ownerId,
        key,
        contentType: image.contentType,
        sizeBytes: image.body.byteLength,
        width: image.width,
        height: image.height,
      })
      .returning();
    if (!row) throw new Error("upload row was not written");

    return {
      id: row.id,
      key: row.key,
      width: image.width,
      height: image.height,
      sizeBytes: image.body.byteLength,
    };
  } catch (error) {
    /* No owner row, no object. */
    await store.delete(key).catch(() => {});
    throw error;
  }
};

/** Deletes the bytes of removed uploads. Call AFTER the transaction commits. */
export const removeUploadObjects = async (keys: string[]) => {
  const store = keys.length > 0 ? getObjectStore() : null;
  for (const key of keys) {
    try {
      await store?.delete(key);
    } catch {
      /* The row is already DELETED (never served again); the sweep retries the bytes. */
      logger.error("upload object delete failed", { key });
    }
  }
};

/**
 * Makes `keys` the photos of one record. Every key must be an upload the
 * owner made that is still free or already on this record — a key that is
 * unknown, someone else's, deleted or used elsewhere is refused (404).
 * Returns the keys that were dropped: delete their objects after commit.
 */
export const syncAttachedUploads = async (
  tx: Tx,
  input: {
    ownerId: string;
    targetType: string;
    targetId: string;
    keys: string[];
  },
) => {
  const wanted = [...new Set(input.keys)];
  if (wanted.some((key) => !isStorageKey(key))) {
    throw uploadError("uploadNotFound", HttpStatusCode.NOT_FOUND);
  }

  const current = await tx
    .select({ key: upload.key })
    .from(upload)
    .where(
      and(
        eq(upload.attachedToType, input.targetType),
        eq(upload.attachedToId, input.targetId),
        eq(upload.status, UploadStatus.ATTACHED),
      ),
    )
    .for("update");

  if (wanted.length > 0) {
    const rows = await tx
      .select()
      .from(upload)
      .where(
        and(eq(upload.ownerId, input.ownerId), inArray(upload.key, wanted)),
      )
      .for("update");
    const usable = rows.filter(
      (row) =>
        row.status === UploadStatus.PENDING ||
        (row.status === UploadStatus.ATTACHED &&
          row.attachedToType === input.targetType &&
          row.attachedToId === input.targetId),
    );
    if (usable.length !== wanted.length) {
      throw uploadError("uploadNotFound", HttpStatusCode.NOT_FOUND);
    }

    await tx
      .update(upload)
      .set({
        status: UploadStatus.ATTACHED,
        attachedToType: input.targetType,
        attachedToId: input.targetId,
        attachedAt: new Date(),
      })
      .where(
        and(
          inArray(upload.key, wanted),
          eq(upload.status, UploadStatus.PENDING),
        ),
      );
  }

  const dropped = current
    .map((row) => row.key)
    .filter((key) => !wanted.includes(key));
  if (dropped.length > 0) {
    await tx
      .update(upload)
      .set({ status: UploadStatus.DELETED })
      .where(inArray(upload.key, dropped));
  }

  return dropped;
};

/** Owner deletes a photo that no record uses. Someone else's key is a 404. */
export const deleteOwnUpload = async (input: {
  ownerId: string;
  key: string;
}) => {
  const [row] = await db
    .update(upload)
    .set({ status: UploadStatus.DELETED })
    .where(
      and(
        eq(upload.key, input.key),
        eq(upload.ownerId, input.ownerId),
        eq(upload.status, UploadStatus.PENDING),
      ),
    )
    .returning({ key: upload.key });
  if (!row) throw uploadError("uploadNotFound", HttpStatusCode.NOT_FOUND);

  await removeUploadObjects([row.key]);
  return { key: row.key };
};

/** Bytes of a live upload for the public image route, or null. */
export const readUpload = async (key: string) => {
  if (!isStorageKey(key)) return null;
  const [row] = await db
    .select({ contentType: upload.contentType })
    .from(upload)
    .where(and(eq(upload.key, key), ne(upload.status, UploadStatus.DELETED)));
  if (!row) return null;

  const body = await getObjectStore().get(key);
  return body ? { body, contentType: row.contentType } : null;
};

/** Cron: removes uploads that were never attached (and their bytes). */
export const expirePendingUploads = async (now = new Date(), limit = 200) => {
  const expired = await db
    .update(upload)
    .set({ status: UploadStatus.DELETED })
    .where(
      inArray(
        upload.id,
        db
          .select({ id: upload.id })
          .from(upload)
          .where(
            and(
              eq(upload.status, UploadStatus.PENDING),
              lt(
                upload.createdAt,
                new Date(now.getTime() - PENDING_UPLOAD_TTL_MS),
              ),
            ),
          )
          .limit(limit),
      ),
    )
    .returning({ key: upload.key });

  await removeUploadObjects(expired.map((row) => row.key));
  return { expired: expired.length };
};
