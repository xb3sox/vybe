/**
 * Messaging: sending (plain text, idempotency, rate limit), blocks in both directions, banned and unverified accounts.
 * Real Postgres database (`<DATABASE_URL db>_test_msg_send`, recreated empty on every run).
 * Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { body, setupMessagesTest, TIMEOUT } from "./messages-fixtures";

import type { MessagesTest, SentMessage as Sent } from "./messages-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

vi.setConfig({ testTimeout: 60_000 });

let t: MessagesTest;

beforeAll(async () => {
  t = await setupMessagesTest("msg_send");
}, TIMEOUT);

afterAll(async () => {
  await t?.cleanup();
});

const call: MessagesTest["call"] = (...args) => t.call(...args);
const send: MessagesTest["send"] = (...args) => t.send(...args);
const sendOk: MessagesTest["sendOk"] = (...args) => t.sendOk(...args);
const fixture = () => t.fixture();
const messageCount = (id: string) => t.messageCount(id);
const key = () => t.key();

describe("sending", () => {
  it("stores plain text exactly as typed: markup is never interpreted", async () => {
    const f = await fixture();
    const markup = `<script>alert(1)</script> <b>bold</b> &amp; "quotes"`;
    const stored = await sendOk(f.guest, f.threadId, `  ${markup}  `);
    expect(stored.body).toBe(markup);

    const list = await body<{ items: { body: string }[] }>(
      await call(`/${f.threadId}/messages`, f.host),
    );
    expect(list.items[0]?.body).toBe(markup);
    const [row] = await t.db
      .select()
      .from(t.schema.message)
      .where(t.orm.eq(t.schema.message.id, stored.id));
    expect(row?.body).toBe(markup);
  });

  it("trims, strips control and bidi-override characters, and enforces the length cap", async () => {
    const f = await fixture();
    const cleaned = await sendOk(f.guest, f.threadId, "a\u0000b‮c\r\nd");
    expect(cleaned.body).toBe("abc\nd");

    for (const bad of ["", "   \n  ", "x".repeat(2001)]) {
      expect((await send(f.guest, f.threadId, bad)).status).toBe(422);
    }
    expect((await send(f.guest, f.threadId, "x".repeat(2000))).status).toBe(
      201,
    );
    expect(
      (
        await call(`/${f.threadId}/messages`, f.guest, {
          json: { body: "short key", clientId: "k" },
        })
      ).status,
    ).toBe(422);
  });

  it("makes a retry with the same key return the first message, never a second one", async () => {
    const f = await fixture();
    const clientId = key();

    const first = await send(f.guest, f.threadId, "once", clientId);
    const again = await send(f.guest, f.threadId, "once", clientId);
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    const a = await body<Sent>(first);
    const b = await body<Sent>(again);
    expect(b.message.id).toBe(a.message.id);
    expect(b.duplicate).toBe(true);

    /* Parallel retries too. */
    const key2 = key();
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        send(f.guest, f.threadId, "parallel", key2).then((r) => body<Sent>(r)),
      ),
    );
    expect(new Set(results.map((r) => r.message.id)).size).toBe(1);
    expect(await messageCount(f.threadId)).toBe(2);

    /* The same key cannot smuggle in a different text. */
    const reused = await send(f.guest, f.threadId, "different", clientId);
    expect(reused.status).toBe(409);
    expect(await messageCount(f.threadId)).toBe(2);
  });

  it("limits each sender to 30 a minute in the database, retries excepted", async () => {
    const f = await fixture();
    const other = await fixture();

    const keys = Array.from({ length: 30 }, () => key());
    for (const clientId of keys) {
      expect((await send(f.guest, f.threadId, "spam", clientId)).status).toBe(
        201,
      );
    }
    const over = await send(f.guest, f.threadId, "one too many");
    expect(over.status).toBe(429);
    expect((await body<{ code: string }>(over)).code).toBe(
      "messages:error.rateLimited",
    );
    expect(await messageCount(f.threadId)).toBe(30);

    /* A retry of something already stored is not a new send. */
    const [firstKey] = keys;
    expect((await send(f.guest, f.threadId, "spam", firstKey)).status).toBe(
      200,
    );

    /* The limit is per sender: the host and another pair are unaffected. */
    expect((await send(f.host, f.threadId, "reply")).status).toBe(201);
    expect((await send(other.guest, other.threadId, "hi")).status).toBe(201);

    /* Parallel sends cannot slip past it either. */
    const racer = await fixture();
    const results = await Promise.all(
      Array.from({ length: 40 }, () => send(racer.guest, racer.threadId, "r")),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(30);
    expect(results.filter((r) => r.status === 429)).toHaveLength(10);
    expect(await messageCount(racer.threadId)).toBe(30);
  });
});

describe("send races", () => {
  it("reusing one key across two threads in parallel never errors out of the database", async () => {
    const a = await fixture();
    const second = await t.createListing({ hostId: a.host.id });
    const started = await call("", a.guest, {
      json: { experienceId: second.experienceId },
    });
    const other = (await started.json()) as { id: string };
    const clientId = key();
    const results = await Promise.all([
      send(a.guest, a.threadId, "same", clientId),
      send(a.guest, other.id, "same", clientId),
    ]);
    expect(results.map((r) => r.status).sort((x, y) => x - y)).toEqual([
      201, 409,
    ]);
  });

  it("a send queued behind a block never lands after the block", async () => {
    const f = await fixture();
    for (let round = 0; round < 5; round += 1) {
      const racers = await Promise.all([
        call(`/blocks/${f.guest.id}`, f.host, { method: "PUT" }),
        send(f.guest, f.threadId, `race ${round}`),
      ]);
      const sentOk = racers[1].status === 201;
      expect(await messageCount(f.threadId)).toBe(sentOk ? 1 : 0);
      expect((await send(f.guest, f.threadId, "after")).status).toBe(403);
      await call(`/blocks/${f.guest.id}`, f.host, { method: "DELETE" });
      await t.db
        .delete(t.schema.message)
        .where(t.orm.eq(t.schema.message.conversationId, f.threadId));
    }
  });
});

describe("blocking", () => {
  it("stops starting and sending in both directions, keeps history readable, and is reversible", async () => {
    const f = await fixture();
    await sendOk(f.guest, f.threadId, "before the block");
    await sendOk(f.host, f.threadId, "reply before");

    const blocked = await call(`/blocks/${f.host.id}`, f.guest, {
      method: "PUT",
    });
    expect(blocked.status).toBe(200);
    /* Idempotent. */
    expect(
      (await call(`/blocks/${f.host.id}`, f.guest, { method: "PUT" })).status,
    ).toBe(200);

    /* Blocker and blocked get the very same generic refusal. */
    for (const user of [f.guest, f.host]) {
      const refused = await send(user, f.threadId, "after the block");
      expect(refused.status).toBe(403);
      expect((await body<{ code: string }>(refused)).code).toBe(
        "messages:error.unavailable",
      );
    }
    expect(await messageCount(f.threadId)).toBe(2);

    /* History stays readable for both; only the blocker is told about the block. */
    const guestView = await body<{
      canSend: boolean;
      blockedByMe: boolean;
    }>(await call(`/${f.threadId}`, f.guest));
    const hostView = await body<{ canSend: boolean; blockedByMe: boolean }>(
      await call(`/${f.threadId}`, f.host),
    );
    expect(guestView).toMatchObject({ canSend: false, blockedByMe: true });
    expect(hostView).toMatchObject({ canSend: false, blockedByMe: false });
    const history = await body<{ items: unknown[]; canSend: boolean }>(
      await call(`/${f.threadId}/messages`, f.host),
    );
    expect(history.items).toHaveLength(2);
    expect(history.canSend).toBe(false);

    /* Neither side can start a new thread about another listing. */
    const second = await t.createListing({ hostId: f.host.id });
    const startAgain = await call("", f.guest, {
      json: { experienceId: second.experienceId },
    });
    expect(startAgain.status).toBe(403);
    expect(
      (await call("", f.guest, { json: { experienceId: f.experienceId } }))
        .status,
    ).toBe(403);

    const mine = await body<{ items: { user: { id: string } }[] }>(
      await call("/blocks", f.guest),
    );
    expect(mine.items.map((i) => i.user.id)).toEqual([f.host.id]);

    /* Lifting it restores everything. */
    expect(
      (await call(`/blocks/${f.host.id}`, f.guest, { method: "DELETE" }))
        .status,
    ).toBe(200);
    expect((await send(f.host, f.threadId, "back again")).status).toBe(201);
    expect((await send(f.guest, f.threadId, "hello again")).status).toBe(201);
  });

  it("works the other way round too: the host blocks the guest", async () => {
    const f = await fixture();
    await call(`/blocks/${f.guest.id}`, f.host, { method: "PUT" });

    expect((await send(f.guest, f.threadId, "hi")).status).toBe(403);
    expect((await send(f.host, f.threadId, "hi")).status).toBe(403);
    expect(
      (await call("", f.guest, { json: { experienceId: f.experienceId } }))
        .status,
    ).toBe(403);

    /* Lifting someone else's block on me does nothing: only my own rows are removed. */
    await call(`/blocks/${f.host.id}`, f.guest, { method: "DELETE" });
    expect((await send(f.guest, f.threadId, "still blocked")).status).toBe(403);
  });

  it("refuses self-blocks and unknown users", async () => {
    const guest = await t.signIn();
    expect(
      (await call(`/blocks/${guest.id}`, guest, { method: "PUT" })).status,
    ).toBe(422);
    expect(
      (await call("/blocks/ghost-user", guest, { method: "PUT" })).status,
    ).toBe(404);
  });
});

describe("banned and unverified accounts", () => {
  it("refuses an unverified sender and a banned account", async () => {
    const f = await fixture();
    await t.db
      .update(t.schema.user)
      .set({ emailVerified: false })
      .where(t.orm.eq(t.schema.user.id, f.guest.id));

    const unverified = await send(f.guest, f.threadId, "hello");
    expect(unverified.status).toBe(403);
    expect((await body<{ code: string }>(unverified)).code).toBe(
      "shell:error.unverified",
    );
    expect(
      (await call(`/blocks/${f.host.id}`, f.guest, { method: "PUT" })).status,
    ).toBe(403);
    expect(
      (await call(`/message-reports/x`, f.guest, { json: { reason: "SPAM" } }))
        .status,
    ).toBe(403);
    expect(
      (
        await call(`/${f.threadId}/read`, f.guest, {
          json: { upTo: "x" },
        })
      ).status,
    ).toBe(403);

    await t.db
      .update(t.schema.user)
      .set({ emailVerified: true, banned: true })
      .where(t.orm.eq(t.schema.user.id, f.guest.id));
    expect((await send(f.guest, f.threadId, "hello")).status).toBe(403);
    expect((await call(`/${f.threadId}/messages`, f.guest)).status).toBe(403);
    expect((await call("", f.guest)).status).toBe(403);
    expect(await messageCount(f.threadId)).toBe(0);
  });

  it("refuses writes to a suspended or deleted partner without saying why", async () => {
    const f = await fixture();
    await sendOk(f.guest, f.threadId, "hello");
    await t.db
      .update(t.schema.user)
      .set({ banned: true })
      .where(t.orm.eq(t.schema.user.id, f.host.id));

    const refused = await send(f.guest, f.threadId, "are you there?");
    expect(refused.status).toBe(403);
    expect((await body<{ code: string }>(refused)).code).toBe(
      "messages:error.unavailable",
    );
    const view = await body<{ canSend: boolean }>(
      await call(`/${f.threadId}`, f.guest),
    );
    expect(view.canSend).toBe(false);

    const fresh = await t.signIn();
    expect(
      (await call("", fresh, { json: { experienceId: f.experienceId } }))
        .status,
    ).toBe(403);
  });
});
