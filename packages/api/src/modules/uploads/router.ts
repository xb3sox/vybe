import { Hono } from "hono";

import { HttpStatusCode } from "@workspace/shared/constants";

import { requireRole, requireUser, requireVerified } from "../../middleware";
import { requireCronSecret } from "../bookings/cron";
import { MAX_UPLOAD_BYTES, uploadError } from "./image";
import {
  createUpload,
  deleteOwnUpload,
  expirePendingUploads,
  readUpload,
} from "./service";

/** Multipart overhead on top of the file itself. */
const MAX_REQUEST_BYTES = MAX_UPLOAD_BYTES + 64 * 1024;

/**
 * uploads API — mounted at `/api/uploads`.
 * Writes: requireUser → requireVerified → requireRole("HOST"). The server
 * receives the file, checks the bytes, re-encodes it and stores it under a
 * random key. Reads are public (listing photos) and immutable.
 */
export const uploadsRouter = new Hono()
  .post("/", requireUser, requireVerified, requireRole("HOST"), async (c) => {
    /* Refuse oversized bodies before reading them. */
    const declared = Number(c.req.header("content-length") ?? 0);
    if (declared > MAX_REQUEST_BYTES) {
      throw uploadError("uploadTooLarge", HttpStatusCode.PAYLOAD_TOO_LARGE);
    }

    const form = await c.req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File) || file.size === 0) {
      throw uploadError("uploadMissing", HttpStatusCode.BAD_REQUEST);
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      throw uploadError("uploadTooLarge", HttpStatusCode.PAYLOAD_TOO_LARGE);
    }

    const created = await createUpload({
      ownerId: c.var.user.id,
      bytes: Buffer.from(await file.arrayBuffer()),
    });
    return c.json(created, 201);
  })
  .post("/cron/expire", requireCronSecret, async (c) =>
    c.json(await expirePendingUploads()),
  )
  .delete(
    "/:folder/:name",
    requireUser,
    requireVerified,
    requireRole("HOST"),
    async (c) =>
      c.json(
        await deleteOwnUpload({
          ownerId: c.var.user.id,
          key: `${c.req.param("folder")}/${c.req.param("name")}`,
        }),
      ),
  )
  .get("/:folder/:name", async (c) => {
    const found = await readUpload(
      `${c.req.param("folder")}/${c.req.param("name")}`,
    );
    if (!found) {
      throw uploadError("uploadNotFound", HttpStatusCode.NOT_FOUND);
    }

    return new Response(new Uint8Array(found.body), {
      headers: {
        "Content-Type": found.contentType,
        "Content-Length": String(found.body.byteLength),
        /* Keys are random and never reused: safe to cache for good. */
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  });
