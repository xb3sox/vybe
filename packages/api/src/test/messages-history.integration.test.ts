/**
 * Messaging: pagination and since, collapsed notifications, message reports in the admin queue.
 * Real Postgres database (`<DATABASE_URL db>_test_msg_history`, recreated empty on every run).
 * Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { body, setupMessagesTest, TIMEOUT } from "./messages-fixtures";

import type { MessagesTest } from "./messages-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

vi.setConfig({ testTimeout: 60_000 });

let t: MessagesTest;

beforeAll(async () => {
  t = await setupMessagesTest("msg_history");
}, TIMEOUT);

afterAll(async () => {
  await t?.cleanup();
});

const call: MessagesTest["call"] = (...args) => t.call(...args);
const sendOk: MessagesTest["sendOk"] = (...args) => t.sendOk(...args);
const fixture = () => t.fixture();

describe("pagination and since", () => {
  it("pages backwards without gaps or repeats, and polls forward with since", async () => {
    const f = await fixture();
    const sent: string[] = [];
    for (let i = 1; i <= 7; i += 1) {
      sent.push(
        (await sendOk(i % 2 ? f.guest : f.host, f.threadId, `m${i}`)).id,
      );
    }
    type Page = {
      items: { id: string; body: string }[];
      hasMore: boolean;
    };
    const page = async (query: string) => {
      const response = await call(`/${f.threadId}/messages?${query}`, f.guest);
      expect(await response.clone().text()).toContain('"items"');
      return body<Page>(response);
    };

    const newest = await page("limit=3");
    expect(newest.items.map((m) => m.body)).toEqual(["m5", "m6", "m7"]);
    expect(newest.hasMore).toBe(true);

    const older = await page(`limit=3&before=${newest.items[0]?.id}`);
    expect(older.items.map((m) => m.body)).toEqual(["m2", "m3", "m4"]);
    expect(older.hasMore).toBe(true);

    const oldest = await page(`limit=3&before=${older.items[0]?.id}`);
    expect(oldest.items.map((m) => m.body)).toEqual(["m1"]);
    expect(oldest.hasMore).toBe(false);

    const after = await page(`since=${sent[3]}`);
    expect(after.items.map((m) => m.body)).toEqual(["m5", "m6", "m7"]);
    expect((await page(`since=${sent[6]}`)).items).toEqual([]);

    await sendOk(f.host, f.threadId, "m8");
    expect((await page(`since=${sent[6]}`)).items.map((m) => m.body)).toEqual([
      "m8",
    ]);

    /* A cursor from another thread matches nothing instead of leaking. */
    const stranger = await fixture();
    const foreign = await sendOk(stranger.guest, stranger.threadId, "foreign");
    expect((await page(`since=${foreign.id}`)).items).toEqual([]);
    expect((await page(`before=${foreign.id}`)).items).toEqual([]);

    expect(
      (await call(`/${f.threadId}/messages?limit=0`, f.guest)).status,
    ).toBe(422);
    expect(
      (await call(`/${f.threadId}/messages?limit=51`, f.guest)).status,
    ).toBe(422);
  });

  it("keeps order and loses nothing when messages share the same timestamp", async () => {
    const f = await fixture();
    const at = new Date("2026-01-01T10:00:00.000Z");
    await t.db.insert(t.schema.message).values(
      Array.from({ length: 6 }, (_, i) => ({
        id: `tie-${i}`,
        conversationId: f.threadId,
        senderId: f.guest.id,
        body: `t${i}`,
        createdAt: at,
      })),
    );

    const seen: string[] = [];
    let cursor = "";
    for (let guard = 0; guard < 10; guard += 1) {
      const page = await body<{ items: { id: string }[]; hasMore: boolean }>(
        await call(
          `/${f.threadId}/messages?limit=2${cursor ? `&before=${cursor}` : ""}`,
          f.host,
        ),
      );
      seen.unshift(...page.items.map((m) => m.id));
      cursor = page.items[0]?.id ?? "";
      if (!page.hasMore) break;
    }
    expect(seen).toEqual(Array.from({ length: 6 }, (_, i) => `tie-${i}`));

    const polled = await body<{ items: { id: string }[] }>(
      await call(`/${f.threadId}/messages?since=tie-2`, f.host),
    );
    expect(polled.items.map((m) => m.id)).toEqual(["tie-3", "tie-4", "tie-5"]);
  });
});

describe("notifications", () => {
  const unreadMessageNotifications = (userId: string) =>
    t.db
      .select()
      .from(t.schema.notification)
      .where(
        t.orm.and(
          t.orm.eq(t.schema.notification.userId, userId),
          t.orm.eq(t.schema.notification.type, "MESSAGE"),
          t.orm.isNull(t.schema.notification.readAt),
        ),
      );

  it("collapses to one notification per thread while unread, and starts fresh after reading", async () => {
    const f = await fixture();
    await sendOk(f.guest, f.threadId, "one");
    await sendOk(f.guest, f.threadId, "two");
    await sendOk(f.guest, f.threadId, "three");

    const rows = await unreadMessageNotifications(f.host.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      link: `/messages/${f.threadId}`,
      data: { event: "message.new", conversationId: f.threadId, count: 3 },
    });
    /* Facts only: the message text never goes into a notification. */
    expect(JSON.stringify(rows[0]?.data)).not.toContain("three");
    /* The sender is never notified of their own message. */
    expect(await unreadMessageNotifications(f.guest.id)).toHaveLength(0);

    const newest = await t.db
      .select()
      .from(t.schema.message)
      .where(t.orm.eq(t.schema.message.conversationId, f.threadId))
      .orderBy(t.orm.desc(t.schema.message.createdAt));
    await call(`/${f.threadId}/read`, f.host, {
      json: { upTo: newest[0]?.id },
    });
    expect(await unreadMessageNotifications(f.host.id)).toHaveLength(0);

    await sendOk(f.guest, f.threadId, "four");
    const next = await unreadMessageNotifications(f.host.id);
    expect(next).toHaveLength(1);
    expect(next[0]?.data).toMatchObject({ count: 1 });
  });

  it("makes a fresh alert when the bell already cleared the old one", async () => {
    const f = await fixture();
    await sendOk(f.guest, f.threadId, "one");
    await t.db
      .update(t.schema.notification)
      .set({ readAt: new Date() })
      .where(t.orm.eq(t.schema.notification.userId, f.host.id));
    await sendOk(f.guest, f.threadId, "two");
    const rows = await unreadMessageNotifications(f.host.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.data).toMatchObject({ count: 1 });
  });

  it("does not collapse across threads", async () => {
    const guest = await t.signIn();
    const host = await t.signIn({ role: "HOST" });
    const a = await t.createListing({ hostId: host.id });
    const b = await t.createListing({ hostId: host.id });
    for (const listing of [a, b]) {
      const { id } = await body<{ id: string }>(
        await call("", guest, { json: { experienceId: listing.experienceId } }),
      );
      await sendOk(guest, id, "hi");
    }
    expect(await unreadMessageNotifications(host.id)).toHaveLength(2);
  });
});

describe("reporting a message", () => {
  const reportsFor = (messageId: string) =>
    t.db
      .select()
      .from(t.schema.report)
      .where(t.orm.eq(t.schema.report.targetId, messageId));

  it("lands in the admin queue with the message text and its sender as owner", async () => {
    const f = await fixture();
    const rude = await sendOk(f.guest, f.threadId, "pay me outside the app");
    await sendOk(f.guest, f.threadId, "an unrelated second message");

    const response = await call(`/message-reports/${rude.id}`, f.host, {
      json: { reason: "SPAM", note: "  asks to pay outside  " },
    });
    expect(response.status).toBe(201);

    const [row] = await reportsFor(rude.id);
    expect(row).toMatchObject({
      reporterId: f.host.id,
      targetType: "MESSAGE",
      reason: "SPAM",
      details: "asks to pay outside",
      status: "OPEN",
    });

    const queue = await t.moderation.getReports({
      page: 1,
      perPage: 20,
      status: "OPEN",
      targetType: "MESSAGE",
    });
    const item = queue.items.find((entry) => entry.id === row?.id);
    expect(item?.target).toMatchObject({
      type: "MESSAGE",
      exists: true,
      excerpt: "pay me outside the app",
      ownerId: f.guest.id,
    });
    expect(queue.byType.MESSAGE).toBeGreaterThan(0);
    const detail = await t.moderation.getReport(row?.id ?? "");
    expect(detail.target.excerpt).toBe("pay me outside the app");
    expect(detail.target.titleEn).toBe("Desert dinner");
  });

  it("the generic reports service takes a message from a participant only", async () => {
    const { createReport } = await import("../modules/reports/service");
    const f = await fixture();
    const theirs = await sendOk(f.guest, f.threadId, "generic route");
    const input = {
      targetType: "MESSAGE" as const,
      targetId: theirs.id,
      reason: "SPAM" as const,
    };
    const stranger = await t.signIn();
    await expect(
      createReport({ reporterId: stranger.id, input }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      createReport({ reporterId: f.host.id, input }),
    ).resolves.toHaveProperty("id");
  });

  it("refuses your own message, a duplicate, a stranger, a bad reason, and the 10-a-day cap", async () => {
    const f = await fixture();
    const mine = await sendOk(f.host, f.threadId, "my own");
    const theirs = await sendOk(f.guest, f.threadId, "theirs");

    const own = await call(`/message-reports/${mine.id}`, f.host, {
      json: { reason: "SPAM" },
    });
    expect(own.status).toBe(422);

    expect(
      (
        await call(`/message-reports/${theirs.id}`, f.host, {
          json: { reason: "NOT_A_REASON" },
        })
      ).status,
    ).toBe(422);

    expect(
      (
        await call(`/message-reports/${theirs.id}`, f.host, {
          json: { reason: "HARASSMENT" },
        })
      ).status,
    ).toBe(201);
    const duplicate = await call(`/message-reports/${theirs.id}`, f.host, {
      json: { reason: "HARASSMENT" },
    });
    expect(duplicate.status).toBe(409);
    expect(await reportsFor(theirs.id)).toHaveLength(1);

    const stranger = await t.signIn();
    expect(
      (
        await call(`/message-reports/${theirs.id}`, stranger, {
          json: { reason: "SPAM" },
        })
      ).status,
    ).toBe(404);

    /* The cap: nine more reports of anything today, then the next one is refused. */
    await t.db.insert(t.schema.report).values(
      Array.from({ length: 9 }, (_, i) => ({
        reporterId: f.host.id,
        targetType: "USER" as const,
        targetId: `filler-${i}`,
        reason: "SPAM",
      })),
    );
    const another = await sendOk(f.guest, f.threadId, "another one");
    const capped = await call(`/message-reports/${another.id}`, f.host, {
      json: { reason: "SPAM" },
    });
    expect(capped.status).toBe(429);
    expect((await body<{ code: string }>(capped)).code).toBe(
      "messages:error.reportLimit",
    );
  });
});
