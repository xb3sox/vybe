/**
 * VYBE chat socket layer E2E suite [F20 / round-13].
 *
 * Exercises the socket.io mini-service (mini-services/chat-service/index.ts)
 * as spawned by the instrumentation watchdog of the isolated test server on
 * port VYBE_TEST_PORT+3 (=3103; tests/run.ts sets CHAT_SERVICE_PORT for the
 * server env). Auth mirrors production exactly: the httpOnly `vybe_session`
 * JWT cookie is the single source of truth (there is NO bearer-token
 * fallback), so every socket here presents a REAL session cookie captured
 * from the HTTP register endpoint on :3100.
 *
 * Semantics mirrored from mini-services/chat-service/index.ts (observed, not
 * assumed):
 *   - handshake completes BEFORE the async cookie check → a bad cookie still
 *     fires client "connect", then the "auth:error" event, then the server
 *     force-disconnects (never a connect_error)
 *   - "join:conv" joins the conv:<id> room silently (no ack); "typing" is
 *     relayed only to OTHER sockets inside the room → used here as a
 *     deterministic membership confirmation handshake
 *   - "message:send" acks { ok, message } where message is the persisted dto
 *     { id, conversationId, senderId, body, createdAt }; the room broadcast
 *     ("message:new") is INCLUSIVE of the sender
 *   - body is trimmed then silently sliced to 2000 chars; a whitespace-only
 *     body is silently dropped (no ack, no row)
 *   - 30 messages / rolling minute / ACCOUNT → app-level "error" event
 *     "You're sending messages too fast" + ack { ok:false }, socket stays up
 *   - the recipient unread badge (type MESSAGE) is skipped only when the
 *     recipient has a socket inside the conversation room at send time
 *   - FORMER FIRST-EMIT RACE, FIXED in [R13-F20]: the service used to register
 *     its listeners only after the async cookie auth resolved, so an emit
 *     fired immediately on "connect" could be silently dropped. Listeners now
 *     register synchronously and every handler queues behind the socket's
 *     authReady promise — emit-on-connect is deterministic (regression-tested
 *     below). The retry helpers are kept as harmless idempotent hardening.
 *   - KNOWN TRANSPORT FLAKE (not service logic): ~1 in ~25 websocket upgrades
 *     stalls with no client-side error; a stalled attempt is dropped and a
 *     fresh connection is opened (service semantics are still asserted
 *     strictly — only the transport is retried).
 *
 * Run: bun run test  (orchestrated by tests/run.ts next to tests/api.test.ts)
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { PrismaClient } from "@prisma/client";
import path from "node:path";
import { io, type Socket } from "socket.io-client";

const PORT = Number(process.env.VYBE_TEST_PORT || 3100);
const BASE = `http://localhost:${PORT}`;
// the chat child listens on test port + 3, loopback only (127.0.0.1)
const CHAT_PORT = PORT + 3;
const CHAT_URL = `http://127.0.0.1:${CHAT_PORT}`;
const TEST_DB = `file:${path.join(process.cwd(), "db", "test.db")}`;

const db = new PrismaClient({ datasources: { db: { url: TEST_DB } } });

// ---------------------------------------------------------------- utilities
type MessageDTO = {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  createdAt: string;
};
type SendAck = { ok: boolean; message?: MessageDTO };

/** unique-ish email generator so repeat runs never collide (api.test.ts pattern) */
let emailSeq = 0;
const uniqEmail = (prefix: string) =>
  `${prefix}.${Date.now().toString(36)}.${++emailSeq}@test.vybe.io`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Maybe<T> = T | null | undefined | false;
/** poll until fn() yields a truthy value; throws on timeout — never open-ended */
async function waitFor<T>(
  fn: () => Maybe<T> | Promise<Maybe<T>>,
  timeoutMs: number,
  stepMs = 50
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const v = await fn();
    if (v) return v as T;
    await sleep(stepMs);
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms`);
}

/** minimal HTTP client mirroring tests/api.test.ts (register returns the session cookie) */
class Client {
  cookie: string | null = null;
  constructor(readonly xff: string) {}

  async req(method: string, p: string, body?: unknown) {
    const res = await fetch(BASE + p, {
      method,
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": this.xff,
        ...(this.cookie ? { cookie: this.cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) this.cookie = setCookie.split(";")[0];
    let json: any = null;
    try {
      json = await res.json();
    } catch {
      /* non-JSON */
    }
    if (json !== null) {
      const s = JSON.stringify(json);
      expect(s).not.toContain("passwordHash");
    }
    return { status: res.status, json };
  }
  post(p: string, body?: unknown) {
    return this.req("POST", p, body);
  }
}

type ChatUser = { c: Client; id: string; name: string; cookie: string };

let xffSeq = 0;
/** register a fresh user over HTTP; the Set-Cookie is the chat handshake credential */
async function newChatUser(name: string): Promise<ChatUser> {
  const c = new Client(`10.78.0.${++xffSeq}`);
  const email = uniqEmail("chat");
  const res = await c.post("/api/auth/register", {
    name,
    email,
    password: "Password123!",
    role: "GUEST",
  });
  expect(res.status).toBe(201);
  // [R67/B1] register mints no session and no longer returns the id —
  // sign in (the cookie IS the handshake credential); login carries the id
  const login = await c.post("/api/auth/login", { email, password: "Password123!" });
  expect(login.status).toBe(200);
  return { c, id: login.json.data.id as string, name, cookie: c.cookie! };
}

async function startConversation(a: ChatUser, b: ChatUser): Promise<string> {
  const res = await a.c.post("/api/conversations", { partnerId: b.id });
  expect([200, 201]).toContain(res.status);
  return res.json.data.conversationId as string;
}

// ------------------------------------------------------------- socket layer
const liveSockets: Socket[] = [];
function openChatSocket(cookie?: string): Socket {
  const socket = io(CHAT_URL, {
    transports: ["websocket"],
    reconnection: false,
    ...(cookie !== undefined ? { extraHeaders: { cookie } } : {}),
  });
  liveSockets.push(socket);
  return socket;
}

function waitConnect(socket: Socket, timeoutMs = 10_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      socket.off("connect", onConnect);
      socket.off("connect_error", onError);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("chat socket never connected"));
    }, timeoutMs);
    const onConnect = () => {
      cleanup();
      resolve();
    };
    const onError = (err: Error) => {
      cleanup();
      reject(new Error(`connect_error: ${err.message}`));
    };
    socket.once("connect", onConnect);
    socket.once("connect_error", onError);
  });
}

/**
 * Connect a socket that is ACTUALLY usable. Roughly once per few dozen
 * connections the websocket upgrade stalls without any client-side error
 * (observed against the live service; the engine-level handshake never
 * completes and no connect_error fires). A stalled attempt is dropped and a
 * FRESH connection is opened — service semantics are still asserted strictly;
 * only the transport flake is retried.
 */
async function openConnectedSocket(cookie: string | undefined, attempts = 3): Promise<Socket> {
  let lastErr: Error | null = null;
  for (let i = 0; i < attempts; i++) {
    const socket = openChatSocket(cookie);
    try {
      await waitConnect(socket, 8000);
      return socket;
    } catch (e) {
      lastErr = e as Error;
      socket.disconnect(); // drop the stalled attempt
      await sleep(100);
    }
  }
  throw lastErr ?? new Error("chat socket never connected");
}

function waitEvent<T = unknown>(socket: Socket, event: string, timeoutMs = 8000): Promise<T> {
  return new Promise((resolve, reject) => {
    const on = (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    };
    const timer = setTimeout(() => reject(new Error(`no "${event}" event within ${timeoutMs}ms`)), timeoutMs);
    socket.once(event, on);
  });
}

function waitDisconnect(socket: Socket, timeoutMs = 8000): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("socket was never disconnected")), timeoutMs);
    socket.once("disconnect", (reason: string) => {
      clearTimeout(timer);
      resolve(String(reason));
    });
  });
}

function sendWithAck(
  socket: Socket,
  payload: { conversationId: string; body: string; clientId?: string },
  timeoutMs = 8000
): Promise<SendAck> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("message:send ack never arrived")), timeoutMs);
    socket.emit("message:send", payload, (res: SendAck) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

/**
 * Retry-until-acked first send. Since [R13-F20] the server queues packets
 * that arrive before auth completes, so a first emit can no longer be
 * dropped by the service; the retry loop remains as harmless, idempotent
 * hardening against transport-level flakes (same clientId → dedupe key
 * makes a re-run idempotent).
 */
async function sendUntilAcked(
  socket: Socket,
  payload: { conversationId: string; body: string; clientId: string },
  timeoutMs = 10_000
): Promise<SendAck> {
  const deadline = Date.now() + timeoutMs;
  let ack: SendAck | null = null;
  while (!ack && Date.now() < deadline) {
    ack = await new Promise<SendAck | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), 300);
      socket.emit("message:send", payload, (res: SendAck) => {
        clearTimeout(timer);
        resolve(res);
      });
    });
  }
  if (!ack) throw new Error("message:send ack never arrived within " + timeoutMs + "ms");
  return ack;
}

function collectMessages(socket: Socket): MessageDTO[] {
  const got: MessageDTO[] = [];
  socket.on("message:new", (m: MessageDTO) => got.push(m));
  return got;
}

/**
 * [R13-F20] regression probe: connect raw and emit join:conv + message:send
 * IMMEDIATELY inside the client "connect" callback — no retries, no settle
 * delay. With the listener-registration fix this is deterministic (handlers
 * queue behind authReady); on a regression the emits land before the server
 * has listeners and the ack never arrives, failing the probe. The bounded
 * per-attempt timeout also recycles the rare transport stall.
 */
async function emitOnConnectProbe(
  user: ChatUser,
  conversationId: string,
  body: string,
  attempts = 3
): Promise<{ sock: Socket; ack: SendAck }> {
  let lastErr: Error | null = null;
  for (let i = 0; i < attempts; i++) {
    const sock = openChatSocket(user.cookie);
    try {
      const ack = await new Promise<SendAck>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("emit-on-connect ack never arrived")),
          8000
        );
        sock.once("connect", () => {
          sock.emit("join:conv", { conversationId });
          sock.emit(
            "message:send",
            { conversationId, body, clientId: crypto.randomUUID() },
            (res: SendAck) => {
              clearTimeout(timer);
              resolve(res);
            }
          );
        });
      });
      return { sock, ack };
    } catch (e) {
      lastErr = e as Error;
      sock.disconnect();
      await sleep(100);
    }
  }
  throw lastErr ?? new Error("emit-on-connect probe failed");
}

/**
 * Deterministic join confirmation. The server relays "typing" only to OTHER
 * sockets inside conv:<id>, so the listener receiving it proves the LISTENER
 * joined the room — no join ack exists. join:conv AND typing are re-emitted
 * from BOTH sides on every cycle: idempotent server-side, and this also
 * hardens against transport-level stalls (the emit race itself was fixed in
 * [R13-F20]); stopping one side's typing as soon as its own flag flips would
 * deadlock the handshake (the peer can no longer prove ITS membership).
 */
async function confirmBothInRoom(a: Socket, b: Socket, conversationId: string): Promise<void> {
  let aGotTyping = false;
  let bGotTyping = false;
  a.on("typing", () => {
    aGotTyping = true;
  });
  b.on("typing", () => {
    bGotTyping = true;
  });
  await waitFor(() => {
    a.emit("join:conv", { conversationId }); // idempotent server-side
    b.emit("join:conv", { conversationId });
    a.emit("typing", { conversationId, typing: true });
    b.emit("typing", { conversationId, typing: true });
    return aGotTyping && bGotTyping;
  }, 8000, 150);
}

// ------------------------------------------------------------------- suite
describe("chat socket layer [round-13]", () => {
  beforeAll(async () => {
    // the orchestrator already proved :3100/api health; additionally wait for
    // the chat child (spawned by the server's instrumentation watchdog) to
    // answer the engine.io polling endpoint
    const up = await waitFor(async () => {
      try {
        const res = await fetch(`${CHAT_URL}/socket.io/?EIO=4&transport=polling`);
        return res.status === 200 ? true : null;
      } catch {
        return null; // not up yet
      }
    }, 60_000, 500);
    expect(up).toBe(true);
  }, 120_000);

  afterEach(() => {
    // drop every socket opened by the test; badge tests rely on fresh users
    // never connected elsewhere, so async server-side cleanup is harmless
    for (const s of liveSockets.splice(0)) s.disconnect();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  test("valid session cookie: socket connects and partner-scoped presence flips online", async () => {
    const alice = await newChatUser("Presence Alice");
    const bob = await newChatUser("Presence Bob");
    await startConversation(alice, bob); // they are conversation partners

    // bob connects FIRST so its listener is ready; presence is delivered to
    // the partner's personal room (user:<id>), joined automatically on auth
    const bobSock = await openConnectedSocket(bob.cookie);
    const presence = waitEvent<{ userId: string; online: boolean }>(bobSock, "presence", 8000);

    const aliceSock = await openConnectedSocket(alice.cookie); // auth failure would disconnect instead

    const p = await presence;
    expect(p.userId).toBe(alice.id);
    expect(p.online).toBe(true);
  }, 45_000);

  test("missing or invalid cookie: auth:error then a server-forced disconnect", async () => {
    // both shapes hit the same authSocket(null) path: no vybe_session cookie
    // at all, and a cookie whose JWT cannot verify
    for (const cookie of [undefined, "vybe_session=garbage.token.value"]) {
      const sock = openChatSocket(cookie);
      // attach the disconnect listener FIRST — the server closes the socket
      // right after emitting auth:error, so ordering must be preserved here
      const disconnectP = waitDisconnect(sock, 8000);
      const err = await waitEvent<{ message: string }>(sock, "auth:error", 8000);
      expect(err.message).toBe("Please sign in to chat");
      const reason = await disconnectP;
      expect(typeof reason).toBe("string");
    }
  }, 30_000);

  test("join:conv + message:send: recipient receives message:new with the exact dto", async () => {
    const alice = await newChatUser("Relay Alice");
    const bob = await newChatUser("Relay Bob");
    const convId = await startConversation(alice, bob);

    const aliceSock = await openConnectedSocket(alice.cookie);
    const bobSock = await openConnectedSocket(bob.cookie);
    aliceSock.emit("join:conv", { conversationId: convId });
    bobSock.emit("join:conv", { conversationId: convId });
    await confirmBothInRoom(aliceSock, bobSock, convId);

    const aMsgs = collectMessages(aliceSock);
    const bMsgs = collectMessages(bobSock);

    const clientId = crypto.randomUUID();
    const body = `hello from alice — ${crypto.randomUUID()}`;
    const ack = await sendUntilAcked(aliceSock, { conversationId: convId, body, clientId });
    expect(ack.ok).toBe(true);
    expect(ack.message?.body).toBe(body);

    // the room broadcast is inclusive of the sender: BOTH sockets receive it
    const [aMsg, bMsg] = await Promise.all([
      waitFor(() => aMsgs.find((m) => m.id === ack.message!.id), 5000),
      waitFor(() => bMsgs.find((m) => m.id === ack.message!.id), 5000),
    ]);
    expect(bMsg.conversationId).toBe(convId);
    expect(bMsg.senderId).toBe(alice.id);
    expect(bMsg.body).toBe(body);
    expect(Number.isNaN(Date.parse(bMsg.createdAt))).toBe(false);
    expect(aMsg).toEqual(bMsg); // one dto object broadcast to the whole room

    // persisted with the client dedupe key, mirroring the HTTP path
    const row = await waitFor(() => db.message.findUnique({ where: { id: ack.message!.id } }), 5000);
    expect(row?.senderId).toBe(alice.id);
    expect(row?.body).toBe(body);
    expect(row?.clientId).toBe(clientId);
  }, 45_000);

  test("input sanitation: >2000-char body silently capped, whitespace-only body silently dropped", async () => {
    const alice = await newChatUser("Cap Alice");
    const bob = await newChatUser("Cap Bob");
    const convId = await startConversation(alice, bob);
    const sock = await openConnectedSocket(alice.cookie);

    // cap semantics: body.trim().slice(0, 2000) — NO error event, the ack and
    // the persisted row both carry the capped body
    const long = `  ${"y".repeat(2100)}  `;
    const ack = await sendUntilAcked(sock, {
      conversationId: convId,
      body: long,
      clientId: crypto.randomUUID(),
    });
    expect(ack.ok).toBe(true);
    expect(ack.message?.body).toBe("y".repeat(2000));
    expect(ack.message?.body?.length).toBe(2000);
    const row = await waitFor(() => db.message.findUnique({ where: { id: ack.message!.id } }), 5000);
    expect(row?.body).toBe("y".repeat(2000));

    // whitespace-only body → silently ignored: the server never acks and
    // never persists. Absence needs a bounded observation window (ack
    // round-trips land in tens of ms); the DB count is the hard assertion.
    const countBefore = await db.message.count({ where: { conversationId: convId } });
    let ghostAcked = false;
    sock.emit("message:send", { conversationId: convId, body: "   \n\t  " }, () => {
      ghostAcked = true;
    });
    await sleep(1500);
    expect(ghostAcked).toBe(false);
    expect(await db.message.count({ where: { conversationId: convId } })).toBe(countBefore);
  }, 45_000);

  test("rate limit: the 31st message in a rolling minute acks ok:false with an error event", async () => {
    // dedicated fresh account — the bucket is per USER, not per socket
    const rat = await newChatUser("Rate Rat");
    const pat = await newChatUser("Rate Pat");
    const convId = await startConversation(rat, pat);
    const sock = await openConnectedSocket(rat.cookie);
    sock.emit("join:conv", { conversationId: convId }); // membership not needed for acks

    // first send retries until the ack lands (first-emit-vs-auth race); the
    // dropped attempts never reach the handler, so they consume no budget
    const first = await sendUntilAcked(sock, {
      conversationId: convId,
      body: "burst 1",
      clientId: crypto.randomUUID(),
    });
    if (!first.ok) throw new Error(`message 1/30 was limited too early: ${JSON.stringify(first)}`);

    for (let i = 2; i <= 30; i++) {
      const ack = await sendWithAck(sock, {
        conversationId: convId,
        body: `burst ${i}`,
        clientId: crypto.randomUUID(),
      });
      if (!ack.ok) throw new Error(`message ${i}/30 was limited too early: ${JSON.stringify(ack)}`);
    }

    // the 31st: app-level "error" event + ack { ok:false } — no disconnect
    const errP = waitEvent<{ message: string }>(sock, "error", 8000);
    const ack31 = await sendWithAck(sock, { conversationId: convId, body: "one too many" });
    expect(ack31.ok).toBe(false);
    expect(ack31.message).toBeUndefined();
    expect((await errP).message).toBe("You're sending messages too fast");
    expect(await db.message.count({ where: { conversationId: convId } })).toBe(30);
    expect(sock.connected).toBe(true); // limiting does not kill the socket
  }, 60_000);

  test("offline recipient: a MESSAGE unread badge is created for the recipient", async () => {
    const alice = await newChatUser("Badge Alice");
    const bob = await newChatUser("Badge Bob");
    const convId = await startConversation(alice, bob);
    const sock = await openConnectedSocket(alice.cookie); // bob never connects → never live

    const body = "offline badge probe";
    const ack = await sendUntilAcked(sock, {
      conversationId: convId,
      body,
      clientId: crypto.randomUUID(),
    });
    expect(ack.ok).toBe(true);

    // the badge lands in the same transaction as the message — committed by
    // ack time; the waitFor only guards against driver-side visibility lag.
    // [A4-D8/R65] the bare startConversation above now ALSO mints a "New
    // conversation from ..." MESSAGE badge carrying the SAME type+link, so
    // an unanchored findFirst could shadow onto that row; the title-grammar
    // filter pins the probe to the message-send badge and the test still
    // FAILS if that badge is missing (the waitFor times out).
    const badge = await waitFor(
      () =>
        db.notification.findFirst({
          where: {
            userId: bob.id,
            type: "MESSAGE",
            link: `/conversations/${convId}`,
            title: { startsWith: "New message from" },
          },
        }),
      5000
    );
    expect(badge?.title).toBe(`New message from ${alice.name}`);
    expect(badge?.body).toBe(body.slice(0, 100));
  }, 45_000);

  test("emit-on-connect: join+message fired immediately on connect are delivered [R13-F20]", async () => {
    const alice = await newChatUser("Race Alice");
    const bob = await newChatUser("Race Bob");
    const convId = await startConversation(alice, bob);

    // recipient joins through the guarded handshake and listens
    const bobSock = await openConnectedSocket(bob.cookie);
    bobSock.emit("join:conv", { conversationId: convId });
    const bMsgs = collectMessages(bobSock);

    // sender emits BOTH events inside its own connect callback (the exact
    // pattern MessagesView uses on open) — pre-fix these raced the async
    // auth and were silently dropped
    const body = "emit-on-connect probe";
    const { sock, ack } = await emitOnConnectProbe(alice, convId, body);
    expect(ack.ok).toBe(true);
    expect(ack.message?.body).toBe(body);

    // room membership proves the immediate join:conv was NOT dropped
    await waitFor(() => bMsgs.find((m) => m.id === ack.message!.id), 5000);
  }, 45_000);

  test("live recipient inside the room: the unread badge is skipped", async () => {
    const alice = await newChatUser("Live Alice");
    const bob = await newChatUser("Live Bob");
    const convId = await startConversation(alice, bob);
    const aliceSock = await openConnectedSocket(alice.cookie);
    const bobSock = await openConnectedSocket(bob.cookie);
    aliceSock.emit("join:conv", { conversationId: convId });
    bobSock.emit("join:conv", { conversationId: convId });
    const bMsgs = collectMessages(bobSock);
    await confirmBothInRoom(aliceSock, bobSock, convId);

    for (const [i, body] of ["live probe one", "live probe two"].entries()) {
      const ack =
        i === 0
          ? await sendUntilAcked(aliceSock, { conversationId: convId, body, clientId: crypto.randomUUID() })
          : await sendWithAck(aliceSock, { conversationId: convId, body, clientId: crypto.randomUUID() });
      expect(ack.ok).toBe(true);
      // bob actually receiving the message proves room membership at send time
      await waitFor(() => bMsgs.find((m) => m.id === ack.message!.id), 5000);
    }

    // [A4-D8/R65] the bare startConversation above now mints a "New
    // conversation from ..." MESSAGE badge for bob (same type+link), so the
    // skip assertion filters to message-send badges (title grammar) — the
    // live-room suppression contract is unchanged: ZERO message badges.
    const badges = await db.notification.findMany({
      where: {
        userId: bob.id,
        type: "MESSAGE",
        link: `/conversations/${convId}`,
        title: { startsWith: "New message from" },
      },
    });
    expect(badges).toHaveLength(0);
    // the bare-conversation badge itself DID land — the [A4-D8/R65]
    // guarantee that the recipient always learns the thread exists
    const convBadge = await db.notification.findFirst({
      where: {
        userId: bob.id,
        type: "MESSAGE",
        link: `/conversations/${convId}`,
        title: { startsWith: "New conversation from" },
      },
    });
    expect(convBadge).not.toBeNull();
    expect(convBadge?.title).toBe(`New conversation from ${alice.name}`);
    expect(convBadge?.body).toBeNull();
  }, 45_000);
});
