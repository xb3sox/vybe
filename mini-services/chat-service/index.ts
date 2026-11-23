// VYBE Chat Service — real-time messaging over socket.io (port 3003)
// Auth: verifies the same httpOnly JWT cookie used by the Next.js app.
// Persistence: writes messages to the shared SQLite DB via Prisma.

import { createServer } from "http";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Server, type Socket } from "socket.io";
import { PrismaClient } from "@prisma/client";
import { jwtVerify } from "jose";

// [R5-ENV1] Self-serve env loading. bun loads .env from the CWD only, so when
// launched from this directory (.zscripts launcher / manual start) the
// project-root .env is invisible and the service crashed with
// "AUTH_SECRET required" even though the file was healthy (AUDIT R5).
// Fill ONLY variables not already present in the process environment — an
// inherited env always wins, preserving the [A2-14] "parent passes it through"
// contract for production supervision.
(function loadRootEnv(): void {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  try {
    for (const line of readFileSync(resolve(root, ".env"), "utf8").split(/\r?\n/)) {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
      if (!m) continue;
      const key = m[1];
      if (key in process.env) continue; // inherited env always wins
      let value = m[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  } catch {
    // .env unreadable is acceptable when the parent exports everything itself
  }
})();

// fail fast on a missing/weak signing secret — never run with a guessable key
if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) {
  throw new Error("AUTH_SECRET required");
}

// [A2-14] fail fast on a missing DATABASE_URL — the parent process (Next.js
// instrumentation / start.sh) always passes one through; a hardcoded path would
// silently point the service at the wrong database.
if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL required (must be inherited from the parent process)");
}

const db = new PrismaClient({
  datasources: { db: { url: process.env.DATABASE_URL } },
});

const SECRET = new TextEncoder().encode(process.env.AUTH_SECRET);

const httpServer = createServer();
const io = new Server(httpServer, {
  // [B8][S1-5] use the socket.io DEFAULT path ("/socket.io") on both sides.
  // The previous `path: "/"` override made EVERY path a live engine.io
  // endpoint and the "Caddy needs this" comment was wrong — the gateway
  // forwards /socket.io (and the ?XTransformPort=3003 probe) to this port
  // regardless; the client has always used the default path.
  cors: { origin: true, credentials: true, methods: ["GET", "POST"] },
  // [A3-9] same-origin gate: a browser Origin must match the host the browser
  // actually saw. [R23] the gateway does NOT forward Host unchanged — it
  // port-strips it ("localhost" for a request to "localhost:81", probe-verified),
  // which silently rejected every browser handshake (WS upgrades died as 502,
  // polling handshakes refused → endless "Connecting…"). The gateway's
  // X-Forwarded-Host carries the true host:port, so it is checked first; plain
  // Host stays as the fallback for direct (non-gateway) connections. Security
  // posture is unchanged: X-Forwarded-Host is set by our own gateway from the
  // real request host, so a cross-origin browser still fails the match.
  // No Origin header → non-browser client → allow.
  allowRequest: (req, callback) => {
    const origin = req.headers.origin;
    if (!origin) return callback(null, true);
    try {
      const xfh = req.headers["x-forwarded-host"];
      const host = (Array.isArray(xfh) ? xfh[0] : xfh) || req.headers.host;
      if (host && new URL(origin).host === host.split(",")[0].trim()) return callback(null, true);
      console.debug(`[chat] rejected handshake origin: ${origin} (host: ${host})`);
    } catch {
      console.debug(`[chat] rejected handshake origin (unparseable): ${origin}`);
    }
    callback(null, false);
  },
  pingTimeout: 60000,
  pingInterval: 25000,
});

interface AuthedSocket extends Socket {
  data: { userId: string; name: string; tokenVersion: number };
}

const onlineUsers = new Map<string, Set<string>>(); // userId -> socketIds

// [A1-12] per-USER message rate limit (not per-socket): reconnecting cannot
// reset the budget. Max 30 messages per rolling minute per account.
const MESSAGE_RATE_LIMIT = 30;
const MESSAGE_RATE_WINDOW_MS = 60_000;
const rateBuckets = new Map<string, { windowStart: number; count: number }>();

// [B8][S1-5] periodic pruning keeps the in-process maps bounded — without it,
// one stale entry per disconnected user lingers forever.
const PRUNE_INTERVAL_MS = 5 * 60_000;
function pruneInternalMaps(): void {
  const now = Date.now();
  // rate buckets whose window has rolled over are dead weight
  for (const [userId, b] of rateBuckets)
    if (now - b.windowStart >= MESSAGE_RATE_WINDOW_MS) rateBuckets.delete(userId);
  // [R62-RV-M4] same rollover eviction for the read-receipt buckets
  for (const [userId, b] of readRateBuckets)
    if (now - b.windowStart >= MESSAGE_RATE_WINDOW_MS) readRateBuckets.delete(userId);
  // partner cache entries older than their TTL are evicted (they would be
  // recomputed on demand anyway)
  for (const [userId, entry] of partnerCache)
    if (now - entry.cachedAt >= PARTNER_CACHE_TTL_MS) partnerCache.delete(userId);
}
setInterval(pruneInternalMaps, PRUNE_INTERVAL_MS).unref();

function underRateLimit(userId: string): boolean {
  const now = Date.now();
  const b = rateBuckets.get(userId);
  if (!b || now - b.windowStart >= MESSAGE_RATE_WINDOW_MS) {
    rateBuckets.set(userId, { windowStart: now, count: 1 });
    return true;
  }
  if (b.count >= MESSAGE_RATE_LIMIT) return false;
  b.count += 1;
  return true;
}

// [R62-RV-M4] "read" events run a DB read + conditional write per emit —
// unlike "typing" (a pure in-memory relay) they contend the single-writer
// SQLite path, exactly like the HTTP twin this round rate-limited at
// 120/min. A separate bucket so reads neither consume nor inflate the
// message budget; 30/min covers join + per-incoming-message receipts.
const READ_RATE_LIMIT = 30;
const readRateBuckets = new Map<string, { windowStart: number; count: number }>();
function underReadRateLimit(userId: string): boolean {
  const now = Date.now();
  const b = readRateBuckets.get(userId);
  if (!b || now - b.windowStart >= MESSAGE_RATE_WINDOW_MS) {
    readRateBuckets.set(userId, { windowStart: now, count: 1 });
    return true;
  }
  if (b.count >= READ_RATE_LIMIT) return false;
  b.count += 1;
  return true;
}

// [A1-12] presence is scoped to conversation partners only. Partner ids are
// cached per user for 60s so a presence flip does not re-query both
// Conversation columns every time.
const PARTNER_CACHE_TTL_MS = 60_000;
const partnerCache = new Map<string, { ids: string[]; cachedAt: number }>();

async function partnerIdsOf(userId: string): Promise<string[]> {
  const cached = partnerCache.get(userId);
  const now = Date.now();
  if (cached && now - cached.cachedAt < PARTNER_CACHE_TTL_MS) return cached.ids;
  const convos = await db.conversation.findMany({
    where: { OR: [{ userAId: userId }, { userBId: userId }] },
    select: { userAId: true, userBId: true },
    take: 200, // [B10][D1-9] bound the partner scan; presence stays best-effort
  });
  const ids = [
    ...new Set(convos.map((c) => (c.userAId === userId ? c.userBId : c.userAId))),
  ];
  partnerCache.set(userId, { ids, cachedAt: now });
  return ids;
}

async function emitPresence(userId: string, online: boolean): Promise<void> {
  let ids: string[];
  try {
    ids = await partnerIdsOf(userId);
  } catch (e) {
    console.error("[chat] presence partner lookup failed", e);
    return;
  }
  for (const pid of ids) io.in(`user:${pid}`).emit("presence", { userId, online });
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

async function authSocket(
  socket: Socket
): Promise<{ userId: string; name: string; tokenVersion: number } | null> {
  try {
    const cookies = parseCookies(socket.request.headers.cookie);
    // [B8][S1-5] cookie-only auth: the httpOnly session cookie is the single
    // source of truth. The handshake.auth?.token bearer fallback was removed —
    // it let any script fabricate a token outside the browser's cookie jar.
    const token = cookies["vybe_session"];
    if (!token) return null;
    const { payload } = await jwtVerify(token, SECRET);
    const userId = payload.sub as string;
    if (!userId) return null;
    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user || user.status === "SUSPENDED") return null;
    // [A3-1] tokenVersion revocation — mirrors src/lib/auth.ts getSessionUser:
    // a token issued before the user's current tokenVersion is invalid.
    if (typeof payload.ver !== "number" || payload.ver !== user.tokenVersion)
      return null;
    return { userId: user.id, name: user.name, tokenVersion: user.tokenVersion };
  } catch {
    return null;
  }
}

async function isParticipant(conversationId: string, userId: string): Promise<boolean> {
  const convo = await db.conversation.findUnique({
    where: { id: conversationId },
    select: { userAId: true, userBId: true },
  });
  if (!convo) return false;
  return convo.userAId === userId || convo.userBId === userId;
}

function messageDto(m: { id: string; conversationId: string; senderId: string; body: string; createdAt: Date }) {
  return {
    id: m.id,
    conversationId: m.conversationId,
    senderId: m.senderId,
    body: m.body,
    createdAt: m.createdAt.toISOString(),
  };
}

// [A3-16] rooms-per-socket cap: a socket can only join a bounded number of
// conversation rooms (silently dropped beyond the cap — join:conv is
// best-effort). The socket's own auto-room plus the user:<id> personal room
// count toward the total, so effectively MAX-2 conversations are joinable.
const MAX_ROOMS_PER_SOCKET = 50;

// [R64/RV-F4] sentinel thrown INSIDE the persist transaction when a block
// landed after the pre-tx wall check — caught by the send handler's outer
// catch to emit the same block message instead of a generic failure
// (never serialized to the client as an internal error). Delivery note: the
// user-visible feedback rides the ack ok:false → HTTP-fallback 403 path —
// the client registers no socket.on("error") listener (pre-existing pattern
// family: the [A3-16] rate-limit emit has the same belt-only shape), so the
// emit is defense-in-depth, not the UI path.
class BlockedMidSendError extends Error {
  constructor() {
    super("blocked mid-send");
    this.name = "BlockedMidSendError";
  }
}

io.on("connection", (socket: Socket) => {
  // [R13-F20] Listeners are registered synchronously BEFORE authentication.
  // Previously `await authSocket(socket)` ran first, so a packet emitted
  // immediately after the client's "connect" event (join:conv, message:send
  // — exactly what MessagesView does) arrived while no listener existed and
  // was silently dropped: fast clients could intermittently miss live
  // messaging. Every handler below awaits this socket's `authReady` instead;
  // a failed auth still emits auth:error + force-disconnects, and turns every
  // handler into a no-op — auth enforcement is unchanged. `disconnect` is
  // registered immediately too, and a socket that dies mid-auth never
  // registers presence at all (the old ordering leaked a presence entry).
  const s = socket as AuthedSocket;
  const authReady: Promise<{
    userId: string;
    name: string;
    tokenVersion: number;
  } | null> = authSocket(socket).then((auth) => {
    if (!auth) {
      socket.emit("auth:error", { message: "Please sign in to chat" });
      socket.disconnect(true);
      return null;
    }
    if (!socket.connected) return null; // died during auth — register nothing
    s.data.userId = auth.userId;
    s.data.name = auth.name;
    s.data.tokenVersion = auth.tokenVersion; // [D-F5] re-checked on every message:send

    // [A1-12] personal room so presence can be delivered per-recipient
    s.join(`user:${auth.userId}`);

    // presence (scoped to this user's conversation partners)
    if (!onlineUsers.has(auth.userId)) onlineUsers.set(auth.userId, new Set());
    onlineUsers.get(auth.userId)!.add(socket.id);
    emitPresence(auth.userId, true);
    return auth;
  });

  s.on("join:conv", async ({ conversationId }: { conversationId: string }) => {
    if (!(await authReady)) return;
    try {
      if (typeof conversationId !== "string") return;
      if (!(await isParticipant(conversationId, s.data.userId))) return;
      // [A3-16] bound room membership per socket; beyond the cap the join is
      // silently dropped (the client can reconnect fresh when it needs a room)
      if (s.rooms.size >= MAX_ROOMS_PER_SOCKET) return;
      s.join(`conv:${conversationId}`);
    } catch (e) {
      console.error("[chat] join:conv error", e);
    }
  });

  s.on(
    "message:send",
    async (
      data: { conversationId: string; body: string; clientId?: string },
      ack?: (result: { ok: boolean; message?: unknown }) => void
    ) => {
      try {
        if (!(await authReady)) return;
        const { conversationId, body, clientId } = data || {
          conversationId: "",
          body: "",
        };
        if (typeof conversationId !== "string" || typeof body !== "string") return;
        const trimmed = body.trim().slice(0, 2000);
        if (!trimmed) return;
        if (!underRateLimit(s.data.userId)) {
          s.emit("error", { message: "You're sending messages too fast" });
          if (typeof ack === "function") ack({ ok: false });
          return;
        }
        // [A4-M3/R64] participant gate + partner resolution in ONE row read
        // (the isParticipant helper stays for join:conv/typing — message:send
        // additionally needs the partner id for the block check below, so it
        // reads the row directly instead of the boolean helper).
        const convoRow = await db.conversation.findUnique({
          where: { id: conversationId },
          select: { userAId: true, userBId: true },
        });
        if (
          !convoRow ||
          (convoRow.userAId !== s.data.userId && convoRow.userBId !== s.data.userId)
        )
          return;

        // [A4-M3/R64] block wall, BEFORE the persist transaction (same check as
        // the HTTP fallback POST /api/conversations/[id]): either direction of
        // block between sender and partner stops the send — no message row, no
        // notification, no broadcast. The single shared message never says
        // WHICH side blocked (privacy: the blocked party must not learn whether
        // they were blocked or the partner blocked themselves off).
        const partnerId =
          convoRow.userAId === s.data.userId ? convoRow.userBId : convoRow.userAId;
        const blockRow = await db.blockedUser.findFirst({
          where: {
            OR: [
              { blockerId: s.data.userId, blockedId: partnerId },
              { blockerId: partnerId, blockedId: s.data.userId },
            ],
          },
          select: { id: true },
        });
        if (blockRow) {
          s.emit("error", { message: "You can no longer message this user" });
          if (typeof ack === "function") ack({ ok: false });
          return;
        }

        // [A3-1] re-check account status: a user suspended mid-session must not
        // keep sending messages through an already-open socket.
        // Round-4 audit [D-F5]: also re-check tokenVersion — logout bumps it,
        // which revokes the JWT; an open socket must die with it.
        const sender = await db.user.findUnique({
          where: { id: s.data.userId },
          select: { status: true, tokenVersion: true },
        });
        if (
          !sender ||
          sender.status === "SUSPENDED" ||
          sender.tokenVersion !== s.data.tokenVersion
        ) {
          if (typeof ack === "function") ack({ ok: false });
          s.emit("auth:error", {
            message: sender?.status === "SUSPENDED" ? "Your account is suspended" : "Session expired",
          });
          s.disconnect(true);
          return;
        }

        // client-generated dedupe key: replaying the same clientId returns the
        // existing message to the sender only, without creating a duplicate
        if (typeof clientId === "string" && clientId.length > 0) {
          const existing = await db.message.findUnique({ where: { clientId } });
          if (existing && existing.conversationId === conversationId) {
            const dto = messageDto(existing);
            s.emit("message:new", dto);
            if (typeof ack === "function") ack({ ok: true, message: dto });
            return;
          }
        }

        let message;
        try {
          // [A1-8] persist atomically: message + lastMessageAt + recipient badge
          message = await db.$transaction(async (tx) => {
            // [R64/RV-F4] in-tx re-run of the block wall: a BlockedUser row
            // minted between the pre-tx check and this write must not let the
            // message + notification land (the pre-tx check stays for the
            // cheap early-out; this is the race-closing verdict). SQLite's
            // single-writer serialization makes the read-then-write atomic
            // here — the same TOCTOU shape as the [A3-1]/[D-F5] re-checks.
            const racedBlock = await tx.blockedUser.findFirst({
              where: {
                OR: [
                  { blockerId: s.data.userId, blockedId: partnerId },
                  { blockerId: partnerId, blockedId: s.data.userId },
                ],
              },
              select: { id: true },
            });
            if (racedBlock) throw new BlockedMidSendError();
            const m = await tx.message.create({
              data: {
                conversationId,
                senderId: s.data.userId,
                body: trimmed,
                clientId:
                  typeof clientId === "string" && clientId.length > 0 ? clientId : null,
              },
            });
            await tx.conversation.update({
              where: { id: conversationId },
              data: {
                lastMessageAt: new Date(),
                // [A4-M3/R64] a new incoming message unarchives the thread for
                // the RECIPIENT — their side's marker is cleared in the same
                // atomic write (mirrors the HTTP fallback POST transaction).
                // Membership (who is A/B) is immutable, so the row read before
                // the transaction is safe to branch on here.
                ...(convoRow.userAId === s.data.userId
                  ? { archivedBAt: null }
                  : { archivedAAt: null }),
              },
            });
            // unread badge for recipient — always created, matching the HTTP path
            const convo = await tx.conversation.findUnique({
              where: { id: conversationId },
              select: { userAId: true, userBId: true },
            });
            if (convo) {
              const recipientId =
                convo.userAId === s.data.userId ? convo.userBId : convo.userAId;
              // [A3-16] live-read optimization: when the recipient currently
              // has a socket joined to this conversation room they see the
              // message in real time (message:new below), so the unread badge
              // notification is skipped. Membership lives in the socket.io
              // room set (userId -> socket data), not the onlineUsers map.
              // Fail open: any lookup error still creates the badge.
              let recipientLive = false;
              try {
                const roomSockets = await io
                  .in(`conv:${conversationId}`)
                  .fetchSockets();
                recipientLive = roomSockets.some(
                  (sock) =>
                    (sock as { data?: { userId?: string } }).data?.userId ===
                    recipientId
                );
              } catch {
                recipientLive = false;
              }
              if (!recipientLive) {
                await tx.notification.create({
                  data: {
                    userId: recipientId,
                    type: "MESSAGE",
                    title: `New message from ${s.data.name}`,
                    body: trimmed.slice(0, 100),
                    link: `/conversations/${conversationId}`, // [A4-8]
                  },
                });
              }
            }
            return m;
          });
        } catch (err) {
          // [R64/RV-F4] block raced the send inside the transaction — surface
          // the exact block message (same words as the pre-tx wall) and stop
          if (err instanceof BlockedMidSendError) {
            s.emit("error", { message: "You can no longer message this user" });
            if (typeof ack === "function") ack({ ok: false });
            return;
          }
          // lost a create race on the same clientId — emit the winner back
          if (
            typeof clientId === "string" &&
            clientId.length > 0 &&
            (err as { code?: string })?.code === "P2002"
          ) {
            const winner = await db.message.findUnique({ where: { clientId } });
            if (winner && winner.conversationId === conversationId) {
              const dto = messageDto(winner);
              s.emit("message:new", dto);
              if (typeof ack === "function") ack({ ok: true, message: dto });
              return;
            }
          }
          throw err;
        }

        const dto = messageDto(message);

        io.to(`conv:${conversationId}`).emit("message:new", dto);

        if (typeof ack === "function") ack({ ok: true, message: dto });
      } catch (e) {
        console.error("[chat] message:send error", e);
        if (typeof ack === "function") ack({ ok: false });
      }
    }
  );

  s.on("typing", async ({ conversationId, typing }: { conversationId: string; typing: boolean }) => {
    if (!(await authReady)) return;
    try {
      if (typeof conversationId !== "string") return;
      // only participants may relay typing indicators into a room
      if (!(await isParticipant(conversationId, s.data.userId))) return;
      s.to(`conv:${conversationId}`).emit("typing", {
        conversationId,
        userId: s.data.userId,
        name: s.data.name,
        typing: !!typing,
      });
    } catch (e) {
      console.error("[chat] typing error", e);
    }
  });

  // [R62-D9] live "Seen" push: the client emits "read" whenever it (re)joins
  // an open thread or a fresh partner message lands in it. The service advances
  // the reader's DB read marker (lastReadAAt / lastReadBAt — the same columns
  // the HTTP GET /api/conversations/[id] forward-only write uses) and
  // broadcasts the receipt to the room, so the partner's "Seen" label goes live
  // without a re-fetch. Marker write is a single conditional statement (stale
  // events and races with the HTTP path can never regress it); throttled per
  // user at 30/min (R62-RV-M4 — the write is NOT the typing event's in-memory
  // class) and participant-gated.
  s.on("read", async ({ conversationId }: { conversationId: string }) => {
    if (!(await authReady)) return;
    try {
      if (typeof conversationId !== "string") return;
      if (!underReadRateLimit(s.data.userId)) return;
      const convo = await db.conversation.findUnique({
        where: { id: conversationId },
        select: { userAId: true, userBId: true },
      });
      // participant gate (the same isParticipant check, reading the row once
      // so the writer side below knows which marker column to advance)
      if (!convo || (convo.userAId !== s.data.userId && convo.userBId !== s.data.userId))
        return;
      const now = new Date();
      const isA = convo.userAId === s.data.userId;
      // monotonic conditional update: only fires when the new timestamp is
      // strictly newer than the stored marker (null = nothing read yet)
      const advanced = await db.conversation.updateMany({
        where: {
          id: conversationId,
          OR: isA
            ? [{ lastReadAAt: null }, { lastReadAAt: { lt: now } }]
            : [{ lastReadBAt: null }, { lastReadBAt: { lt: now } }],
        },
        data: isA ? { lastReadAAt: now } : { lastReadBAt: now },
      });
      if (advanced.count > 0) {
        io.in(`conv:${conversationId}`).emit("read", {
          conversationId,
          userId: s.data.userId,
          at: now.toISOString(),
        });
      }
    } catch (e) {
      console.error("[chat] read error", e);
    }
  });

  s.on("disconnect", () => {
    // await authReady so a socket that disconnects mid-auth cleans up (or,
    // via the socket.connected guard above, never registered at all)
    void authReady.then((auth) => {
      if (!auth) return;
      const ids = onlineUsers.get(auth.userId);
      if (ids) {
        ids.delete(socket.id);
        if (ids.size === 0) {
          onlineUsers.delete(auth.userId);
          emitPresence(auth.userId, false);
        }
      }
    });
  });

  s.on("error", (e) => console.error("[chat] socket error", e));
});

// [B8][S1-5] read the port from the environment so the Next.js bootstrap
// (src/instrumentation.ts) and this service always agree on where to listen
const PORT = Number(process.env.CHAT_SERVICE_PORT) || 3003;
// [R5-E-5] fail fast and loud on listen errors (EADDRINUSE from a port-probe
// race or an orphan holder) — dying immediately lets the supervisor/watchdog
// stay authoritative instead of leaving a stale service bound to the port
httpServer.on("error", (err) => {
  console.error("[chat] server error:", err);
  process.exit(1);
});
httpServer.listen(PORT, "127.0.0.1", () => {
  // [A3-16] loopback bind: the gateway (Caddy) and the Next.js watchdog probe
  // are same-host; nothing ever needs to reach this service off-box.
  console.log(`[chat] VYBE chat service running on 127.0.0.1:${PORT}`);
});

// [R5-E-2] graceful shutdown: httpServer.close() alone never completes while
// upgraded socket.io connections are alive (engine.io only ends them via
// io.close()), so the process hung until SIGKILL and skipped db.$disconnect.
// Close through socket.io first, then force-exit after a grace period.
function shutdown(): void {
  console.log("[chat] shutting down");
  io.close(() => process.exit(0));
  setTimeout(() => {
    void db
      .$disconnect()
      .catch(() => undefined)
      .then(() => process.exit(0));
  }, 3000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
