/**
 * Messaging: starting threads, participant-only access (IDOR), unread counts and marking read.
 * Real Postgres database (`<DATABASE_URL db>_test_msg_threads`, recreated empty on every run).
 * Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { body, setupMessagesTest, TIMEOUT } from "./messages-fixtures";

import type { SignedInUser } from "./bookings-fixtures";
import type { MessagesTest } from "./messages-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

vi.setConfig({ testTimeout: 60_000 });

let t: MessagesTest;

beforeAll(async () => {
  t = await setupMessagesTest("msg_threads");
}, TIMEOUT);

afterAll(async () => {
  await t?.cleanup();
});

const call: MessagesTest["call"] = (...args) => t.call(...args);
const send: MessagesTest["send"] = (...args) => t.send(...args);
const sendOk: MessagesTest["sendOk"] = (...args) => t.sendOk(...args);
const fixture = () => t.fixture();
const messageCount = (id: string) => t.messageCount(id);
const unreadFor = (user: SignedInUser) => t.unreadFor(user);

describe("starting a thread", () => {
  it("is idempotent under parallel requests: one thread, every caller gets it", async () => {
    const guest = await t.signIn();
    const host = await t.signIn({ role: "HOST" });
    const listing = await t.createListing({ hostId: host.id });

    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        call("", guest, { json: { experienceId: listing.experienceId } }),
      ),
    );
    const results = await Promise.all(
      responses.map((response) =>
        body<{ id: string; created: boolean }>(response),
      ),
    );

    expect(responses.every((r) => r.status === 200 || r.status === 201)).toBe(
      true,
    );
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(results.filter((r) => r.created)).toHaveLength(1);

    const rows = await t.db
      .select()
      .from(t.schema.conversation)
      .where(
        t.orm.eq(t.schema.conversation.experienceId, listing.experienceId),
      );
    expect(rows).toHaveLength(1);
  });

  it("gives the host the same thread when they open it from the booking", async () => {
    const f = await fixture();
    const paid = await t.confirmedBooking(f.slotId, 1, f.guest.id);

    const response = await call("", f.host, {
      json: { bookingId: paid.bookingId },
    });
    expect(response.status).toBe(200);
    expect((await body<{ id: string }>(response)).id).toBe(f.threadId);
  });

  it("does not let a host cold-message: no booking, wrong booking, unpaid booking", async () => {
    const f = await fixture();

    /* Their own listing, with no booking to point at. */
    const own = await call("", f.host, {
      json: { experienceId: f.experienceId },
    });
    expect(own.status).toBe(422);
    expect((await body<{ code: string }>(own)).code).toBe(
      "messages:error.ownListing",
    );

    /* A booking of another host. */
    const otherHost = await t.signIn({ role: "HOST" });
    const other = await t.createListing({ hostId: otherHost.id });
    const foreign = await t.confirmedBooking(other.slotId, 1);
    expect(
      (await call("", f.host, { json: { bookingId: foreign.bookingId } }))
        .status,
    ).toBe(404);

    /* Own listing but the guest never paid. */
    const unpaid = await t.checkout(f.guest.id, f.slotId, 1);
    const response = await call("", f.host, {
      json: { bookingId: unpaid.bookingId },
    });
    expect(response.status).toBe(403);
    expect((await body<{ code: string }>(response)).code).toBe(
      "messages:error.notAllowed",
    );
  });

  it("refuses a missing listing, a bad body, no session and an unverified account", async () => {
    const guest = await t.signIn();
    const unverified = await t.signIn();
    await t.db
      .update(t.schema.user)
      .set({ emailVerified: false })
      .where(t.orm.eq(t.schema.user.id, unverified.id));
    const f = await fixture();

    expect(
      (await call("", guest, { json: { experienceId: "nope" } })).status,
    ).toBe(404);
    expect((await call("", guest, { json: {} })).status).toBe(422);
    expect(
      (
        await call("", guest, {
          json: { experienceId: "a", bookingId: "b" },
        })
      ).status,
    ).toBe(422);
    expect(
      (await call("", null, { json: { experienceId: f.experienceId } })).status,
    ).toBe(401);

    const blocked = await call("", unverified, {
      json: { experienceId: f.experienceId },
    });
    expect(blocked.status).toBe(403);
    expect((await body<{ code: string }>(blocked)).code).toBe(
      "shell:error.unverified",
    );
  });
});

describe("only participants can read or write (IDOR)", () => {
  it("answers 404 for a stranger on every thread route, and changes nothing", async () => {
    const f = await fixture();
    const first = await sendOk(f.guest, f.threadId, "private hello");
    const stranger = await t.signIn();
    const before = await messageCount(f.threadId);

    expect((await call(`/${f.threadId}`, stranger)).status).toBe(404);
    expect((await call(`/${f.threadId}/messages`, stranger)).status).toBe(404);
    expect(
      (await call(`/${f.threadId}/messages?since=${first.id}`, stranger))
        .status,
    ).toBe(404);
    expect((await send(stranger, f.threadId, "intruder")).status).toBe(404);
    expect(
      (
        await call(`/${f.threadId}/read`, stranger, {
          json: { upTo: first.id },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(`/message-reports/${first.id}`, stranger, {
          json: { reason: "SPAM" },
        })
      ).status,
    ).toBe(404);
    expect((await call("/does-not-exist", stranger)).status).toBe(404);

    expect(await messageCount(f.threadId)).toBe(before);
    expect(await unreadFor(stranger)).toEqual([]);
    expect((await call(`/${f.threadId}/messages`, null)).status).toBe(401);
  });

  it("never exposes email, phone or other private fields of the other person", async () => {
    const f = await fixture();
    await sendOk(f.guest, f.threadId, "hello host");
    for (const [id, name] of [
      [f.host.id, "Omar"],
      [f.guest.id, "Layla"],
    ] as const) {
      await t.db
        .update(t.schema.user)
        .set({ name })
        .where(t.orm.eq(t.schema.user.id, id));
    }
    const [hostRow] = await t.db
      .select()
      .from(t.schema.user)
      .where(t.orm.eq(t.schema.user.id, f.host.id));
    const [guestRow] = await t.db
      .select()
      .from(t.schema.user)
      .where(t.orm.eq(t.schema.user.id, f.guest.id));

    const payloads = await Promise.all([
      call("", f.guest).then((r) => r.text()),
      call(`/${f.threadId}`, f.guest).then((r) => r.text()),
      call(`/${f.threadId}/messages`, f.guest).then((r) => r.text()),
      call("", f.host).then((r) => r.text()),
    ]);
    for (const text of payloads) {
      expect(text).not.toContain(hostRow?.email ?? "never");
      expect(text).not.toContain(guestRow?.email ?? "never");
      expect(text).not.toMatch(/phone|email/i);
    }
    const thread = await body<{ other: Record<string, unknown> }>(
      await call(`/${f.threadId}`, f.guest),
    );
    expect(Object.keys(thread.other).sort()).toEqual(["id", "image", "name"]);
  });
});

describe("unread counts and marking read", () => {
  it("counts only the other person's messages and clears them per side", async () => {
    const f = await fixture();
    await sendOk(f.host, f.threadId, "welcome");
    const second = await sendOk(f.host, f.threadId, "see you soon");
    await sendOk(f.guest, f.threadId, "thanks");

    expect((await unreadFor(f.guest))[0]?.unread).toBe(2);
    expect((await unreadFor(f.host))[0]?.unread).toBe(1);
    expect(await body(await call("/unread-count", f.guest))).toEqual({
      threads: 1,
    });

    /* A stranger cannot clear it, and it is still 2. */
    const stranger = await t.signIn();
    expect(
      (
        await call(`/${f.threadId}/read`, stranger, {
          json: { upTo: second.id },
        })
      ).status,
    ).toBe(404);
    expect((await unreadFor(f.guest))[0]?.unread).toBe(2);

    expect(
      (
        await call(`/${f.threadId}/read`, f.guest, {
          json: { upTo: second.id },
        })
      ).status,
    ).toBe(200);
    expect((await unreadFor(f.guest))[0]?.unread).toBe(0);
    expect(await body(await call("/unread-count", f.guest))).toEqual({
      threads: 0,
    });
    /* The host's own marker did not move. */
    expect((await unreadFor(f.host))[0]?.unread).toBe(1);

    await sendOk(f.host, f.threadId, "one more");
    expect((await unreadFor(f.guest))[0]?.unread).toBe(1);
  });

  it("reads only up to the message on screen: later arrivals stay unread, foreign ids are refused", async () => {
    const f = await fixture();
    const shown = await sendOk(f.host, f.threadId, "on screen");
    await sendOk(f.host, f.threadId, "arrived after");

    const other = await fixture();
    const foreign = await sendOk(other.host, other.threadId, "elsewhere");
    expect(
      (
        await call(`/${f.threadId}/read`, f.guest, {
          json: { upTo: foreign.id },
        })
      ).status,
    ).toBe(404);
    expect(
      (await call(`/${f.threadId}/read`, f.guest, { method: "POST" })).status,
    ).toBe(422);

    await call(`/${f.threadId}/read`, f.guest, { json: { upTo: shown.id } });
    expect((await unreadFor(f.guest))[0]?.unread).toBe(1);
  });

  it("pages the inbox with a cursor and shows suspended partners as the neutral placeholder", async () => {
    const guest = await t.signIn();
    const made: { hostId: string; threadId: string }[] = [];
    for (let i = 0; i < 32; i += 1) {
      const host = await t.signIn({ role: "HOST" });
      const listing = await t.createListing({ hostId: host.id });
      const started = await body<{ id: string }>(
        await call("", guest, { json: { experienceId: listing.experienceId } }),
      );
      made.push({ hostId: host.id, threadId: started.id });
      await t.db.insert(t.schema.message).values({
        conversationId: started.id,
        senderId: host.id,
        body: `m${i}`,
      });
      await t.db
        .update(t.schema.conversation)
        .set({ lastMessageAt: new Date(Date.now() + i * 1000) })
        .where(t.orm.eq(t.schema.conversation.id, started.id));
    }

    interface Page {
      items: { id: string; other: { name: string; image: string | null } }[];
      hasMore: boolean;
    }
    const first = await body<Page>(await call("", guest));
    expect(first.items).toHaveLength(30);
    expect(first.hasMore).toBe(true);
    const last = first.items.at(-1)?.id ?? "";
    const second = await body<Page>(await call(`?before=${last}`, guest));
    expect(second.items).toHaveLength(2);
    expect(second.hasMore).toBe(false);
    const ids = [...first.items, ...second.items].map((i) => i.id);
    expect(new Set(ids).size).toBe(32);

    const target = made[31];
    await t.db
      .update(t.schema.user)
      .set({ banned: true, name: "Secret Name" })
      .where(t.orm.eq(t.schema.user.id, target?.hostId ?? ""));
    const after = await body<Page>(await call("", guest));
    const row = after.items.find((i) => i.id === target?.threadId);
    expect(row?.other).toEqual({ id: target?.hostId, name: "", image: null });
    expect(JSON.stringify(after)).not.toContain("Secret Name");
  });

  it("never shows an email-derived name", async () => {
    const f = await fixture();
    const [row] = await t.db
      .select()
      .from(t.schema.user)
      .where(t.orm.eq(t.schema.user.id, f.host.id));
    await t.db
      .update(t.schema.user)
      .set({ name: row?.email.split("@")[0] ?? "" })
      .where(t.orm.eq(t.schema.user.id, f.host.id));
    const view = await body<{ other: { name: string } }>(
      await call(`/${f.threadId}`, f.guest),
    );
    expect(view.other.name).toBe("");
  });

  it("hides a thread with no message yet, and orders the list by latest activity", async () => {
    const guest = await t.signIn();
    const host = await t.signIn({ role: "HOST" });
    const a = await t.createListing({ hostId: host.id });
    const b = await t.createListing({ hostId: host.id });

    const first = await body<{ id: string }>(
      await call("", guest, { json: { experienceId: a.experienceId } }),
    );
    const second = await body<{ id: string }>(
      await call("", guest, { json: { experienceId: b.experienceId } }),
    );
    expect(await unreadFor(guest)).toEqual([]);
    expect(await unreadFor(host)).toEqual([]);

    await sendOk(guest, first.id, "about the first");
    await sendOk(guest, second.id, "about the second");
    await sendOk(guest, first.id, "again the first");

    const list = await body<{
      items: {
        id: string;
        lastMessage: { preview: string; fromMe: boolean };
        listing: { id: string };
      }[];
    }>(await call("", guest));
    expect(list.items.map((i) => i.id)).toEqual([first.id, second.id]);
    expect(list.items[0]?.lastMessage).toMatchObject({
      preview: "again the first",
      fromMe: true,
    });
    expect(list.items[0]?.listing.id).toBe(a.experienceId);
  });
});
