/**
 * Uploads: every object has an owner row. A new photo is PENDING until a
 * listing references it (ATTACHED); a removed photo is DELETED and its bytes
 * are removed from storage. PENDING rows nobody attached expire (cron).
 *
 * Deleting bytes is an outbox: the key is written to `upload_object_deletion`
 * in the transaction that marks the row DELETED and removed once the storage
 * driver confirms, so a failed or interrupted delete is retried by the sweep.
 *
 * Other slices: call `syncAttachedUploads` inside your own transaction when a
 * record's image keys change, then `removeUploadObjects` after it commits.
 */
import { randomBytes } from "node:crypto";

import { and, count, eq, inArray, lt, ne, sql } from "@workspace/db";
import { upload, uploadObjectDeletion, user } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { HttpStatusCode, UploadStatus } from "@workspace/shared/constants";
import { logger } from "@workspace/shared/logger";

import { OUTPUT_CONTENT_TYPE, processImage, uploadError } from "./image";
import {
  deleteAvatarObject,
  getObjectStore,
  isAvatarKey,
  isStorageKey,
} from "./storage";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A host may hold this many photos that no listing uses yet. */
export const MAX_PENDING_UPLOADS = 24;
/** Unattached uploads are removed after this long. */
export const PENDING_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;
/** The sweep leaves deletions alone this long (the request that queued them is still at it). */
export const DELETION_RETRY_AFTER_MS = 60_000;

export const UploadFolder = {
  LISTINGS: "listings",
} as const;
export type UploadFolder = (typeof UploadFolder)[keyof typeof UploadFolder];

const newKey = (folder: UploadFolder) =>
  `${folder}/${randomBytes(18).toString("base64url")}.webp`;

/** Records that these objects must go. Same transaction as the row change. */
const queueObjectDeletion = async (tx: Tx, keys: string[]) => {
  if (keys.length === 0) return;
  await tx
    .insert(uploadObjectDeletion)
    .values(keys.map((key) => ({ key })))
    .onConflictDoNothing();
};

/**
 * A queued profile photo (`avatars/<owner>/<uuid>.<ext>`). The owner's row is
 * locked first, so a profile change waits for this delete (or this delete sees
 * the change): a key that is the CURRENT photo again is dropped from the queue
 * and never deleted. The trigger of migration 0031 also un-queues a key put back.
 */
const removeAvatar = (key: string) =>
  db.transaction(async (tx) => {
    const ownerId = key.split("/")[1] ?? "";
    const [owner] = await tx
      .select({
        isCurrent: sql<boolean>`coalesce(avatar_storage_key(${user.image}) = ${key}, false)`,
      })
      .from(user)
      .where(eq(user.id, ownerId))
      .for("update");
    if (!owner?.isCurrent) await deleteAvatarObject(key);
    await tx
      .delete(uploadObjectDeletion)
      .where(eq(uploadObjectDeletion.key, key));
  });

/**
 * Deletes the bytes of removed uploads and clears them from the outbox. Call
 * AFTER the transaction commits. A failure stays queued for the sweep.
 */
export const removeUploadObjects = async (keys: string[]) => {
  let removed = 0;
  for (const key of keys) {
    try {
      /* Account deletion and profile changes also queue profile photos (kit bucket, own key shape). */
      if (isAvatarKey(key)) {
        await removeAvatar(key);
      } else {
        await getObjectStore().delete(key);
        await db
          .delete(uploadObjectDeletion)
          .where(eq(uploadObjectDeletion.key, key));
      }
      removed += 1;
    } catch {
      /* The row is already DELETED (never served again); the sweep retries the bytes. */
      logger.error("upload object delete failed", { key });
      await db
        .update(uploadObjectDeletion)
        .set({ attempts: sql`${uploadObjectDeletion.attempts} + 1` })
        .where(eq(uploadObjectDeletion.key, key))
        .catch(() => {});
    }
  }
  return removed;
};

/** Cron: object deletions that failed or were interrupted, oldest first. */
export const retryObjectDeletions = async (now = new Date(), limit = 200) => {
  const due = await db
    .select({ key: uploadObjectDeletion.key })
    .from(uploadObjectDeletion)
    .where(
      lt(
        uploadObjectDeletion.updatedAt,
        new Date(now.getTime() - DELETION_RETRY_AFTER_MS),
      ),
    )
    .orderBy(uploadObjectDeletion.createdAt)
    .limit(limit);

  const removed = await removeUploadObjects(due.map((row) => row.key));
  return { due: due.length, removed };
};

/**
 * Takes one of the owner's upload slots BEFORE any image work: a per-owner
 * advisory lock makes "count, then insert" atomic, so parallel requests
 * cannot all slip under the cap. The slot is a PENDING row for the final key.
 */
const reserveSlot = (ownerId: string, key: string) =>
  db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`upload:${ownerId}`}, 0))`,
    );
    const [pending] = await tx
      .select({ total: count() })
      .from(upload)
      .where(
        and(
          eq(upload.ownerId, ownerId),
          eq(upload.status, UploadStatus.PENDING),
        ),
      );
    if ((pending?.total ?? 0) >= MAX_PENDING_UPLOADS) {
      throw uploadError("uploadLimit", HttpStatusCode.TOO_MANY_REQUESTS);
    }

    await tx.insert(upload).values({
      ownerId,
      key,
      contentType: OUTPUT_CONTENT_TYPE,
      sizeBytes: 0,
    });
  });

/** Gives the slot back when the photo was refused or could not be stored. */
const releaseSlot = async (key: string) => {
  await db.transaction(async (tx) => {
    await tx.delete(upload).where(eq(upload.key, key));
    /* The object may or may not have been written: make sure it goes. */
    await queueObjectDeletion(tx, [key]);
  });
  await removeUploadObjects([key]);
};

/** Validates, re-encodes (no EXIF/GPS) and stores one photo for its owner. */
export const createUpload = async (input: {
  ownerId: string;
  bytes: Buffer;
  folder?: UploadFolder;
}) => {
  const key = newKey(input.folder ?? UploadFolder.LISTINGS);
  await reserveSlot(input.ownerId, key);

  try {
    const image = await processImage(input.bytes);
    await getObjectStore().put(key, image.body, image.contentType);
    const [row] = await db
      .update(upload)
      .set({
        sizeBytes: image.body.byteLength,
        width: image.width,
        height: image.height,
      })
      .where(and(eq(upload.key, key), eq(upload.status, UploadStatus.PENDING)))
      .returning({ id: upload.id });
    if (!row) throw new Error("upload slot was lost");

    return {
      id: row.id,
      key,
      width: image.width,
      height: image.height,
      sizeBytes: image.body.byteLength,
    };
  } catch (error) {
    /* No photo, no slot, no object. */
    await releaseSlot(key).catch(() => {});
    throw error;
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
        /* A slot whose photo is still being processed (size 0) is not a photo yet. */
        (row.status === UploadStatus.PENDING && row.sizeBytes > 0) ||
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
    await queueObjectDeletion(tx, dropped);
  }

  return dropped;
};

/** Owner deletes a photo that no record uses. Someone else's key is a 404. */
export const deleteOwnUpload = async (input: {
  ownerId: string;
  key: string;
}) => {
  const deleted = await db.transaction(async (tx) => {
    const rows = await tx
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
    await queueObjectDeletion(
      tx,
      rows.map((row) => row.key),
    );
    return rows;
  });
  const [row] = deleted;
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

/**
 * Cron: removes uploads that were never attached (and their bytes), then
 * retries object deletions that are still queued.
 */
export const expirePendingUploads = async (now = new Date(), limit = 200) => {
  const expired = await db.transaction(async (tx) => {
    const rows = await tx
      .update(upload)
      .set({ status: UploadStatus.DELETED })
      .where(
        and(
          /* Re-checked on the row itself: a listing save that attached the
             photo while this statement waited on its lock wins, and the photo
             stays. Only rows returned here are ever deleted from storage. */
          eq(upload.status, UploadStatus.PENDING),
          inArray(
            upload.id,
            tx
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
        ),
      )
      .returning({ key: upload.key });
    await queueObjectDeletion(
      tx,
      rows.map((row) => row.key),
    );
    return rows;
  });

  await removeUploadObjects(expired.map((row) => row.key));
  const retried = await retryObjectDeletions(now);
  return { expired: expired.length, retriedDeletions: retried.removed };
};
