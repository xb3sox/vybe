/**
 * #73 — what a guest bought cannot move under them, and money history cannot
 * be erased. REAL Postgres (`<DATABASE_URL db>_test_snapshot`), fake provider.
 * Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupHostTest } from "./host-fixtures";

import type { HostTest } from "./host-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
const DAY_MS = 24 * 60 * 60 * 1000;
let t: HostTest;

beforeAll(async () => {
  t = await setupHostTest("snapshot");
}, TIMEOUT);

afterAll(async () => {
  await t?.cleanup();
});

/** Every table that holds money or its history. */
const MONEY_TABLES = [
  "booking",
  "booking_charge",
  "booking_refund",
  "payment",
  "money_movement",
  "payout",
  "payout_claim",
  "payout_destination",
  "payout_destination_snapshot",
  "host_balance",
  "host_earning",
  "host_earning_adjustment",
];

/** True when Postgres refused the statement for a RESTRICT foreign key. */
const blocked = async (run: () => Promise<unknown>) => {
  const error = await run().then(
    () => null,
    (failure: unknown) => failure,
  );
  const source = (error as { cause?: { code?: string } } | null)?.cause;
  /* ON DELETE RESTRICT reports 23001 on PG 18, 23503 before. */
  return ["23001", "23503"].includes(source?.code ?? "");
};

describe("booking snapshot", () => {
  it("keeps the sold session's end, title, price and terms when the host edits the listing", async () => {
    const host = await t.signIn({ role: "HOST" });
    const draft = await t.draftListing(host);
    await t.db
      .update(t.schema.experience)
      .set({ status: "APPROVED", publishedAt: new Date() })
      .where(t.orm.eq(t.schema.experience.id, draft.id));

    const date = new Date(Date.now() + 5 * DAY_MS).toISOString().slice(0, 10);
    const created = await t.hostCall("/host/slots", host, {
      json: { experienceId: draft.id, date, time: "18:00", capacity: 6 },
    });
    expect(created.status).toBe(201);
    const slotId =
      ((await created.json()) as { created: { id: string }[] }).created[0]
        ?.id ?? "";
    const slotBefore = await t.slotOf(slotId);
    const paid = await t.confirmedBooking(slotId, 2);
    const bookingBefore = await t.bookingOf(paid.bookingId);
    /* 180 minutes from the wizard fields. */
    expect(
      (slotBefore?.endsAt.getTime() ?? 0) -
        (slotBefore?.startsAt.getTime() ?? 0),
    ).toBe(180 * 60_000);

    const [current] = await t.db
      .select({ version: t.schema.experience.version })
      .from(t.schema.experience)
      .where(t.orm.eq(t.schema.experience.id, draft.id));
    const edited = await t.hostCall(`/host/listings/${draft.id}`, host, {
      method: "PATCH",
      json: {
        durationMinutes: 60,
        priceHalalas: 99_000,
        titleEn: "A different title",
        titleAr: "عنوان مختلف تماما",
        version: current?.version,
      },
    });
    expect(edited.status).toBe(200);
    await t.db
      .update(t.schema.experience)
      .set({ cancellationPolicy: "STRICT" })
      .where(t.orm.eq(t.schema.experience.id, draft.id));

    const slotAfter = await t.slotOf(slotId);
    expect(slotAfter?.startsAt).toEqual(slotBefore?.startsAt);
    expect(slotAfter?.endsAt).toEqual(slotBefore?.endsAt);

    const bookingAfter = await t.bookingOf(paid.bookingId);
    expect(bookingAfter).toMatchObject({
      startsAt: bookingBefore?.startsAt,
      endsAt: slotBefore?.endsAt,
      titleEn: "Dinner under the stars",
      titleAr: "عشاء تحت النجوم",
      unitPriceHalalas: 25_000,
      totalHalalas: bookingBefore?.totalHalalas,
      timezone: "Asia/Riyadh",
      cancellationPolicy: "FLEXIBLE",
    });
  });
});

describe("money history", () => {
  it("has no foreign key that cascades or nulls a money row away", async () => {
    const rows = await t.db.execute<{
      table: string;
      parent: string;
      rule: string;
    }>(
      t.orm.sql`select conrelid::regclass::text as table,
        confrelid::regclass::text as parent, confdeltype as rule
        from pg_constraint where contype = 'f'`,
    );
    const money = rows.filter((row) => MONEY_TABLES.includes(row.table));
    /* Every money table has at least one parent, so the check is not vacuous. */
    expect(new Set(money.map((row) => row.table))).toEqual(
      new Set(MONEY_TABLES),
    );
    /* r = RESTRICT, a = NO ACTION: deleting the parent is refused. */
    expect(money.filter((row) => !["r", "a"].includes(row.rule))).toEqual([]);
  });

  it("refuses deleting a host who has earnings, a refund and a payout", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { slotId, experienceId } = await t.createListing({
      hostId: host.id,
    });
    const paid = await t.confirmedBooking(slotId, 1);
    await t.service.cancelBooking({
      bookingId: paid.bookingId,
      actor: { id: paid.guestId, role: "GUEST" },
    });
    await t.db.insert(t.schema.payout).values({
      hostId: host.id,
      amountHalalas: 5_000,
      operationKey: "snapshot-payout",
    });

    expect(
      await blocked(() =>
        t.db.delete(t.schema.user).where(t.orm.eq(t.schema.user.id, host.id)),
      ),
    ).toBe(true);
    expect(
      await blocked(() =>
        t.db
          .delete(t.schema.user)
          .where(t.orm.eq(t.schema.user.id, paid.guestId)),
      ),
    ).toBe(true);
    expect(
      await blocked(() =>
        t.db
          .delete(t.schema.experience)
          .where(t.orm.eq(t.schema.experience.id, experienceId)),
      ),
    ).toBe(true);
    expect(
      await t.db.$count(
        t.schema.bookingRefund,
        t.orm.eq(t.schema.bookingRefund.bookingId, paid.bookingId),
      ),
    ).toBeGreaterThan(0);
    expect(
      await t.db.$count(
        t.schema.payout,
        t.orm.eq(t.schema.payout.hostId, host.id),
      ),
    ).toBe(1);
  });
});
