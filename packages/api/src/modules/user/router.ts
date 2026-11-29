import { Hono } from "hono";
import * as z from "zod";

import { auth } from "@workspace/auth/server";
import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";
import {
  getDeleteUrl,
  getPublicUrl,
  getUploadUrl,
  getObjectUrlSchema,
} from "@workspace/storage/server";

import {
  createAvatarPath,
  isOwnedAvatarPath,
  uploadAvatarSchema,
} from "../../lib/avatar";
import { consumeRateLimit } from "../../lib/rate-limit";
import { requireUser, validate } from "../../middleware";
import { rateLimited } from "../../rate-limits";
import { deleteOwnAccount, getDeletionBlockers } from "./deletion";
import { exportUserData } from "./export";
import { getSession, getSessions } from "./queries";
import { reauthenticate } from "./reauth";

/** "Download my data": three exports a day per account. */
export const EXPORT_RATE_LIMIT = {
  name: "export:user",
  limit: 3,
  windowMs: 24 * 60 * 60 * 1000,
} as const;

const reauthSchema = z.object({ password: z.string().max(256).optional() });

export const userRouter = new Hono()
  .use(requireUser)
  .get("/sessions", async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await getSessions(c.var.user.id));
  })
  .post(
    "/sessions/:id/revoke",
    validate("param", z.object({ id: z.string().min(1) })),
    async (c) => {
      const [session] = await getSession({
        id: c.req.valid("param").id,
        userId: c.var.user.id,
      });

      if (!session) {
        throw new HttpException(HttpStatusCode.NOT_FOUND, {
          code: "error.notFound",
        });
      }

      return c.json(
        await auth.api.revokeSession({
          headers: c.req.raw.headers,
          body: { token: session.token },
        }),
      );
    },
  )
  .post("/avatar", validate("json", uploadAvatarSchema), async (c) => {
    const { contentType, contentLength } = c.req.valid("json");
    const path = createAvatarPath({ ownerId: c.var.user.id, contentType });

    const [{ url: uploadUrl }, { url: publicUrl }] = await Promise.all([
      getUploadUrl({ path, contentType, contentLength }),
      getPublicUrl({ path }),
    ]);

    return c.json({ uploadUrl, publicUrl, path });
  })
  /* Account deletion (tombstone) — PDPL. */
  .get("/deletion", async (c) =>
    c.json({ blockers: await getDeletionBlockers(c.var.user.id) }),
  )
  .post("/deletion", validate("json", reauthSchema), async (c) => {
    await reauthenticate(c, {
      userId: c.var.user.id,
      session: c.var.session,
      password: c.req.valid("json").password,
    });

    return c.json(await deleteOwnAccount(c.var.user.id));
  })
  /* Data export — PDPL right of access. */
  .post("/export", validate("json", reauthSchema), async (c) => {
    await reauthenticate(c, {
      userId: c.var.user.id,
      session: c.var.session,
      password: c.req.valid("json").password,
    });

    const allowance = await consumeRateLimit(EXPORT_RATE_LIMIT, c.var.user.id);
    if (!allowance.allowed) throw await rateLimited(c, allowance.retryAfter);

    const data = await exportUserData(c.var.user.id);
    const day = data.exportedAt.slice(0, 10);

    c.header(
      "Content-Disposition",
      `attachment; filename="vybe-data-${day}.json"`,
    );
    return c.json(data);
  })
  .delete("/avatar", validate("query", getObjectUrlSchema), async (c) => {
    const { path } = c.req.valid("query");

    if (!isOwnedAvatarPath({ path, ownerId: c.var.user.id })) {
      throw new HttpException(HttpStatusCode.FORBIDDEN, {
        code: "error.forbidden",
      });
    }

    return c.json(await getDeleteUrl({ path }));
  });
