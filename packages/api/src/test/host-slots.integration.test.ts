/**
 * Sessions on a REAL Postgres database (`<DATABASE_URL db>_test_hostslots`):
 * Riyadh wall-clock scheduling, repeating runs, the capacity rule and slot
 * cancellation with refunds.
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
  t = await setupHostTest("hostslots");
}, TIMEOUT);

afterAll(async () => {
  await t?.cleanup();
});

const json = async <T>(response: Response) => (await response.json()) as T;
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** The next given weekday (0 = Sunday), at least `minDays` ahead, as a UTC calendar day. */
const nextWeekday = (weekday: number, minDays = 2) => {
  const date = new Date(Date.now() + minDays * DAY_MS);
  while (date.getUTCDay() !== weekday) date.setTime(date.getTime() + DAY_MS);
  return isoDay(date);
};

describe("sessions", () => {
  it("stores the Riyadh wall-clock time, whatever zone the server runs in", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { experienceId } = await t.createListing({ hostId: host.id });
    const date = nextWeekday(3);

    const response = await t.hostCall("/host/slots", host, {
      json: { experienceId, date, time: "00:30", capacity: 6 },
    });
    expect(response.status).toBe(201);
    const { created } = await json<{ created: { id: string }[] }>(response);
    const slot = await t.slotOf(created[0]?.id ?? "");

    /* 00:30 in Riyadh (UTC+3) is 21:30 UTC the day before. */
    const previous = isoDay(
      new Date(new Date(`${date}T00:00:00Z`).getTime() - DAY_MS),
    );
    expect(slot?.startsAt.toISOString()).toBe(`${previous}T21:30:00.000Z`);
    /* The listing lasts 120 minutes; the end is stored, not derived later. */
    expect(slot?.endsAt.toISOString()).toBe(`${previous}T23:30:00.000Z`);
    expect(slot).toMatchObject({ capacity: 6, seatsLeft: 6, status: "OPEN" });

    /* Same start again: nothing new. Yesterday: refused. */
    const again = await t.hostCall("/host/slots", host, {
      json: { experienceId, date, time: "00:30", capacity: 6 },
    });
    expect(again.status).toBe(409);
    const past = await t.hostCall("/host/slots", host, {
      json: {
        experienceId,
        date: isoDay(new Date(Date.now() - 2 * DAY_MS)),
        time: "18:00",
        capacity: 6,
      },
    });
    expect(past.status).toBe(422);
    expect((await json<{ code: string }>(past)).code).toBe(
      "host:error.slotInPast",
    );
  });

  it("repeats on Friday and Saturday across a week boundary, same clock time", async () => {
    const host = await t.signIn({ role: "HOST" });
    /* The fixture's own slot (default: 72 h ahead) must fall outside the
     * Fri–Sat window, or on some weekdays the calendar lists it too. */
    const { experienceId } = await t.createListing({
      hostId: host.id,
      startsInMs: 60 * DAY_MS,
    });
    const friday = nextWeekday(5);
    const until = isoDay(
      new Date(new Date(`${friday}T00:00:00Z`).getTime() + 8 * DAY_MS),
    );

    const response = await t.hostCall("/host/slots", host, {
      json: {
        experienceId,
        date: friday,
        time: "20:00",
        capacity: 8,
        repeat: { weekdays: [5, 6], until },
      },
    });
    expect(response.status).toBe(201);
    const body = await json<{
      created: { startsAt: string }[];
      skipped: number;
    }>(response);
    /* Fri, Sat, next Fri, next Sat. */
    expect(body.created).toHaveLength(4);
    expect(body.skipped).toBe(0);

    const starts = body.created
      .map((slot) => new Date(slot.startsAt))
      .sort((a, b) => a.getTime() - b.getTime());
    const riyadh = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Riyadh",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    expect(starts.map((start) => riyadh.format(start))).toEqual([
      "Fri 20:00",
      "Sat 20:00",
      "Fri 20:00",
      "Sat 20:00",
    ]);
    /* Riyadh has no DST: the second week is exactly 7 × 24h after the first. */
    expect((starts[2]?.getTime() ?? 0) - (starts[0]?.getTime() ?? 0)).toBe(
      7 * DAY_MS,
    );
    expect(starts.every((start) => start.getUTCHours() === 17)).toBe(true);

    /* The calendar lists them on the right local days, flagged by listing. */
    const listed = await json<{ day: string; booked: number }[]>(
      await t.hostCall(
        `/host/slots?from=${friday}&to=${until}&experienceId=${experienceId}`,
        host,
      ),
    );
    expect(listed.map((slot) => slot.day)).toEqual(
      starts.map((start) => isoDay(new Date(start.getTime() + 3 * 3_600_000))),
    );

    /* The listing card and the host home count them (and only this listing's). */
    const cards = await json<{ id: string; upcomingSlots: number }[]>(
      await t.hostCall("/host/listings", host),
    );
    expect(cards.find((card) => card.id === experienceId)?.upcomingSlots).toBe(
      5,
    );
    const other = await t.createListing({ hostId: host.id });
    const overview = await json<{
      actions: { liveWithoutSessions: unknown[] };
      upcomingSessions: unknown[];
    }>(await t.hostCall("/host/overview", host));
    expect(overview.actions.liveWithoutSessions).toEqual([]);
    expect(other.slotId).toBeTruthy();

    /* Limits: a run that is too long or too far ahead is refused. */
    const tooLong = await t.hostCall("/host/slots", host, {
      json: {
        experienceId,
        date: friday,
        time: "09:00",
        capacity: 8,
        repeat: {
          weekdays: [0, 1, 2, 3, 4, 5, 6],
          until: isoDay(
            new Date(new Date(`${friday}T00:00:00Z`).getTime() + 200 * DAY_MS),
          ),
        },
      },
    });
    expect(tooLong.status).toBe(422);
  });

  it("never lets capacity drop below the seats already booked", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { slotId } = await t.createListing({ hostId: host.id, capacity: 10 });
    await t.confirmedBooking(slotId, 4);
    /* A second guest is still paying: held seats count too. */
    await t.checkout((await t.createUser()).id, slotId, 2);
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(4);

    const below = await t.hostCall(`/host/slots/${slotId}`, host, {
      method: "PATCH",
      json: { capacity: 5 },
    });
    expect(below.status).toBe(409);
    expect((await json<{ code: string }>(below)).code).toBe(
      "host:error.capacityBelowBooked",
    );
    expect(await t.slotOf(slotId)).toMatchObject({
      capacity: 10,
      seatsLeft: 4,
    });

    /* Exactly the booked seats: allowed, and the session is now full. */
    const exact = await t.hostCall(`/host/slots/${slotId}`, host, {
      method: "PATCH",
      json: { capacity: 6 },
    });
    expect(exact.status).toBe(200);
    expect(await t.slotOf(slotId)).toMatchObject({
      capacity: 6,
      seatsLeft: 0,
      status: "FULL",
    });

    /* Growing reopens it; parallel edits and a booking never oversell. */
    const guest = await t.createUser();
    const results = await Promise.allSettled([
      t.hostCall(`/host/slots/${slotId}`, host, {
        method: "PATCH",
        json: { capacity: 8 },
      }),
      t.hostCall(`/host/slots/${slotId}`, host, {
        method: "PATCH",
        json: { capacity: 7 },
      }),
      t.checkout(guest.id, slotId, 1).catch(() => null),
    ]);
    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    const slot = await t.slotOf(slotId);
    const live = await t.db
      .select({ guests: t.schema.booking.guests })
      .from(t.schema.booking)
      .where(
        t.orm.and(
          t.orm.eq(t.schema.booking.slotId, slotId),
          t.orm.inArray(t.schema.booking.status, [
            "CONFIRMED",
            "PENDING_PAYMENT",
          ]),
        ),
      );
    const taken = live.reduce((sum, row) => sum + row.guests, 0);
    expect((slot?.capacity ?? 0) - (slot?.seatsLeft ?? 0)).toBe(taken);
    expect(slot?.capacity).toBeGreaterThanOrEqual(taken);

    expect(
      (
        await t.hostCall(`/host/slots/${slotId}`, host, {
          method: "PATCH",
          json: { capacity: 0 },
        })
      ).status,
    ).toBe(422);
  });

  it("cancels a session with a reason and refunds every guest in full", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { slotId } = await t.createListing({ hostId: host.id });
    const first = await t.confirmedBooking(slotId, 2);
    const second = await t.confirmedBooking(slotId, 1);

    expect(
      (await t.hostCall(`/host/slots/${slotId}/cancel`, host, { json: {} }))
        .status,
    ).toBe(422);

    const response = await t.hostCall(`/host/slots/${slotId}/cancel`, host, {
      json: { reason: "Road closed after the rain" },
    });
    expect(response.status).toBe(200);
    expect(await json<Record<string, unknown>>(response)).toMatchObject({
      cancelledBookings: 2,
      refundedHalalas: 22_400 + 11_200,
      failed: 0,
    });
    expect((await t.slotOf(slotId))?.status).toBe("CANCELLED");
    for (const { bookingId } of [first, second]) {
      expect((await t.bookingOf(bookingId))?.status).toBe("CANCELLED");
      expect((await t.paymentOf(bookingId))?.status).toBe("REFUNDED");
    }
    const [note] = await t.db
      .select()
      .from(t.schema.slotCancellation)
      .where(t.orm.eq(t.schema.slotCancellation.slotId, slotId));
    expect(note).toMatchObject({
      reason: "Road closed after the rain",
      cancelledById: host.id,
    });

    /* Already cancelled, or already started: nothing more to do. */
    expect(
      (
        await t.hostCall(`/host/slots/${slotId}/cancel`, host, {
          json: { reason: "Again, by mistake" },
        })
      ).status,
    ).toBe(409);
    const started = await t.startedBooking(host.id);
    const late = await t.hostCall(
      `/host/slots/${started.slotId}/cancel`,
      host,
      {
        json: { reason: "Too late to cancel" },
      },
    );
    expect(late.status).toBe(409);
    expect((await t.bookingOf(started.bookingId))?.status).toBe("CONFIRMED");
  });
});

describe("venue time zone (#74)", () => {
  it("schedules a Dubai venue in Dubai time, not Riyadh time", async () => {
    const host = await t.signIn({ role: "HOST" });
    const draft = await t.draftListing(host);
    const moved = await t.hostCall(`/host/listings/${draft.id}`, host, {
      method: "PATCH",
      json: { city: "Dubai", version: draft.version },
    });
    expect(moved.status).toBe(200);
    const [listing] = await t.db
      .select({ timezone: t.schema.experience.timezone })
      .from(t.schema.experience)
      .where(t.orm.eq(t.schema.experience.id, draft.id));
    expect(listing?.timezone).toBe("Asia/Dubai");

    const date = nextWeekday(3);
    const response = await t.hostCall("/host/slots", host, {
      json: { experienceId: draft.id, date, time: "18:00", capacity: 4 },
    });
    expect(response.status).toBe(201);
    const { created } = await json<{ created: { id: string }[] }>(response);
    const slot = await t.slotOf(created[0]?.id ?? "");
    /* 18:00 in Dubai (UTC+4) is 14:00 UTC; Riyadh time would give 15:00. */
    expect(slot?.startsAt.toISOString()).toBe(`${date}T14:00:00.000Z`);

    const created2 = await t.hostCall("/host/listings", host, {
      json: { titleAr: "جولة في الدوحة", category: "HERITAGE", city: "Doha" },
    });
    expect(created2.status).toBe(201);
    const { id } = await json<{ id: string }>(created2);
    const [doha] = await t.db
      .select({ timezone: t.schema.experience.timezone })
      .from(t.schema.experience)
      .where(t.orm.eq(t.schema.experience.id, id));
    expect(doha?.timezone).toBe("Asia/Qatar");
  });

  it("never moves the zone under upcoming sessions, nor on a save that repeats the city", async () => {
    const host = await t.signIn({ role: "HOST" });
    const draft = await t.draftListing(host);
    const zoneOf = async () =>
      (
        await t.db
          .select({ timezone: t.schema.experience.timezone })
          .from(t.schema.experience)
          .where(t.orm.eq(t.schema.experience.id, draft.id))
      )[0]?.timezone;
    const versionOf = async () =>
      (
        await t.db
          .select({ version: t.schema.experience.version })
          .from(t.schema.experience)
          .where(t.orm.eq(t.schema.experience.id, draft.id))
      )[0]?.version;
    const patch = async (json: Record<string, unknown>) =>
      t.hostCall(`/host/listings/${draft.id}`, host, {
        method: "PATCH",
        json: { ...json, version: await versionOf() },
      });

    const session = await t.hostCall("/host/slots", host, {
      json: {
        experienceId: draft.id,
        date: nextWeekday(3),
        time: "18:00",
        capacity: 4,
      },
    });
    expect(session.status).toBe(201);

    /* Riyadh → Dubai would show the 18:00 session as 19:00: refused. */
    const moved = await patch({ city: "Dubai" });
    expect(moved.status).toBe(409);
    expect(await json<{ code: string }>(moved)).toMatchObject({
      code: "host:error.zoneChangeHasSessions",
    });
    expect(await zoneOf()).toBe("Asia/Riyadh");
    /* Same zone (Riyadh → Jeddah) is fine. */
    expect((await patch({ city: "Jeddah" })).status).toBe(200);

    /* A legacy zone is kept when the save repeats the city. */
    await t.db
      .update(t.schema.experience)
      .set({ timezone: "Asia/Qatar" })
      .where(t.orm.eq(t.schema.experience.id, draft.id));
    expect((await patch({ city: "Jeddah", titleEn: "Kept zone" })).status).toBe(
      200,
    );
    expect(await zoneOf()).toBe("Asia/Qatar");
  });
});
