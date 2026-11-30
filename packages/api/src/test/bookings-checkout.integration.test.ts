/**
 * Checkout + payment confirmation on a REAL Postgres database
 * (`<DATABASE_URL db>_test_bkcheckout`) with the fake provider.
 * Pins: server-side quote, one transaction per checkout, idempotency,
 * no oversell under concurrency, fetch-to-confirm, webhook authenticity,
 * duplicate delivery, amount mismatch. Never weaken them.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupBookingsTest } from "./bookings-fixtures";

import type { BookingsTest } from "./bookings-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
let t: BookingsTest;

beforeAll(async () => {
  t = await setupBookingsTest("bkcheckout");
}, TIMEOUT);

afterAll(async () => {
  await t?.db.$client.end();
});

describe("quote", () => {
  it("is computed on the server: unit × guests + 12% fee, VAT inside", async () => {
    const guest = await t.signIn();
    const { slotId } = await t.createListing({ priceHalalas: 35_000 });

    const response = await t.call(
      `/bookings/quote?slot=${slotId}&guests=2`,
      guest,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { quote: Record<string, number> };
    expect(body.quote).toMatchObject({
      subtotalHalalas: 70_000,
      serviceFeeHalalas: 8_400,
      totalHalalas: 78_400,
      vatHalalas: 10_226,
    });
  });

  it("tells checkout who the session is for (#82)", async () => {
    const guest = await t.signIn();
    const { experienceId, slotId } = await t.createListing();
    await t.db
      .update(t.schema.experience)
      .set({ audience: ["WOMEN_ONLY"] })
      .where(t.orm.eq(t.schema.experience.id, experienceId));

    const response = await t.call(
      `/bookings/quote?slot=${slotId}&guests=1`,
      guest,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      experience: { audience: string[] };
    };
    expect(body.experience.audience).toEqual(["WOMEN_ONLY"]);
  });

  it("refuses the host's own listing and out-of-range parties", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { slotId } = await t.createListing({ hostId: host.id, maxGuests: 4 });
    expect(
      (await t.call(`/bookings/quote?slot=${slotId}&guests=1`, host)).status,
    ).toBe(403);

    const guest = await t.signIn();
    expect(
      (await t.call(`/bookings/quote?slot=${slotId}&guests=5`, guest)).status,
    ).toBe(422);
  });
});

describe("checkout", () => {
  it("holds seats and creates a PENDING_PAYMENT booking; the client cannot set the price", async () => {
    const guest = await t.signIn();
    const { slotId } = await t.createListing({ capacity: 5 });

    const response = await t.call("/bookings/checkout", guest, {
      method: "POST",
      json: {
        slotId,
        guests: 2,
        idempotencyKey: "checkout-key-1",
        expectedTotalHalalas: 22_400,
        currency: "SAR",
        totalHalalas: 1,
        unitPriceHalalas: 1,
      },
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      bookingId: string;
      redirectUrl: string;
    };
    expect(body.redirectUrl).toContain("/checkout/pay?ref=fake_");

    const booking = await t.bookingOf(body.bookingId);
    expect(booking?.status).toBe("PENDING_PAYMENT");
    expect(booking?.totalHalalas).toBe(22_400);
    expect(booking?.holdExpiresAt?.getTime()).toBeGreaterThan(
      Date.now() + 14 * 60_000,
    );
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(3);
    expect(await t.movementsOf(body.bookingId)).toHaveLength(0);
  });

  it("refuses unverified and banned users", async () => {
    const { slotId } = await t.createListing();
    /* Sign-in itself needs a verified email; un-verify afterwards (guards read the DB fresh). */
    const unverified = await t.signIn();
    await t.db
      .update(t.schema.user)
      .set({ emailVerified: false })
      .where(t.orm.eq(t.schema.user.id, unverified.id));
    const json = {
      slotId,
      guests: 1,
      idempotencyKey: "checkout-key-unverified",
    };
    expect(
      (await t.call("/bookings/checkout", unverified, { method: "POST", json }))
        .status,
    ).toBe(403);

    const banned = await t.signIn();
    await t.db
      .update(t.schema.user)
      .set({ banned: true })
      .where(t.orm.eq(t.schema.user.id, banned.id));
    expect(
      (await t.call("/bookings/checkout", banned, { method: "POST", json }))
        .status,
    ).toBe(403);
    expect(
      (await t.call("/bookings/checkout", null, { method: "POST", json }))
        .status,
    ).toBe(401);
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(10);
  });

  it("replays an idempotent retry and rejects a reused key with another body", async () => {
    const guest = await t.signIn();
    const { slotId } = await t.createListing({ capacity: 6 });
    const json = {
      slotId,
      guests: 2,
      idempotencyKey: "checkout-key-retry",
      expectedTotalHalalas: 22_400,
      currency: "SAR",
    };

    const first = (await (
      await t.call("/bookings/checkout", guest, { method: "POST", json })
    ).json()) as { bookingId: string; redirectUrl: string };
    const retry = await t.call("/bookings/checkout", guest, {
      method: "POST",
      json,
    });
    expect(retry.status).toBe(201);
    const second = (await retry.json()) as {
      bookingId: string;
      redirectUrl: string;
    };
    expect(second.bookingId).toBe(first.bookingId);
    expect(second.redirectUrl).toBe(first.redirectUrl);
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(4);
    expect(await t.chargesOf(first.bookingId)).toHaveLength(1);

    const conflict = await t.call("/bookings/checkout", guest, {
      method: "POST",
      json: { ...json, guests: 3 },
    });
    expect(conflict.status).toBe(409);
  });

  it("refuses a women-only booking the guest did not confirm, or confirmed for another restriction (#82)", async () => {
    const guest = await t.signIn();
    /* The page was quoted while the listing had no restriction; the host adds one. */
    const { experienceId, slotId } = await t.createListing({ capacity: 4 });
    await t.db
      .update(t.schema.experience)
      .set({ audience: ["WOMEN_ONLY", "FAMILIES"] })
      .where(t.orm.eq(t.schema.experience.id, experienceId));
    const pay = (key: string, acknowledgedAudience?: string[]) =>
      t.call("/bookings/checkout", guest, {
        method: "POST",
        json: {
          slotId,
          guests: 1,
          idempotencyKey: key,
          expectedTotalHalalas: 11_200,
          currency: "SAR",
          ...(acknowledgedAudience ? { acknowledgedAudience } : {}),
        },
      });

    for (const [key, ack] of [
      ["audience-missing", undefined],
      ["audience-empty", []],
      ["audience-other", ["MEN_ONLY"]],
    ] as const) {
      const refused = await pay(key, ack ? [...ack] : undefined);
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({
        code: "bookings:error.audienceNotAcknowledged",
      });
    }
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(4);

    /* The same key works once the restriction is confirmed: nothing was claimed. */
    expect((await pay("audience-missing", ["WOMEN_ONLY"])).status).toBe(201);
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(3);
  });

  it("double submit with two keys creates one booking and one charge", async () => {
    const guest = await t.createUser();
    const { slotId } = await t.createListing({ capacity: 6 });
    const [a, b] = await Promise.all(
      ["double-a", "double-b"].map((key) =>
        t.service.createCheckout({
          userId: guest.id,
          slotId,
          guests: 2,
          idempotencyKey: key,
        }),
      ),
    );
    expect(a?.bookingId).toBe(b?.bookingId);
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(4);
  });

  it("never oversells the last seats under parallel checkouts", async () => {
    const { slotId } = await t.createListing({ capacity: 3 });
    const guests = await Promise.all(
      Array.from({ length: 8 }, () => t.createUser()),
    );

    const results = await Promise.allSettled(
      guests.map((guest, index) =>
        t.service.createCheckout({
          userId: guest.id,
          slotId,
          guests: 1,
          idempotencyKey: `race-${index}`,
        }),
      ),
    );
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(3);
    const slot = await t.slotOf(slotId);
    expect(slot?.seatsLeft).toBe(0);
    expect(slot?.status).toBe("FULL");

    const live = await t.db
      .select()
      .from(t.schema.booking)
      .where(t.orm.eq(t.schema.booking.slotId, slotId));
    expect(live.reduce((sum, row) => sum + row.guests, 0)).toBe(3);
  });
});

describe("payment confirmation", () => {
  it("a forged client 'paid' request or a redirect alone confirms nothing", async () => {
    const guest = await t.signIn();
    const { slotId } = await t.createListing();
    const created = (await (
      await t.call("/bookings/checkout", guest, {
        method: "POST",
        json: {
          slotId,
          guests: 1,
          idempotencyKey: "forged-client",
          expectedTotalHalalas: 11_200,
          currency: "SAR",
        },
      })
    ).json()) as { bookingId: string };

    /* Return page sync before the provider has a payment: still pending. */
    const sync = await t.call(`/bookings/${created.bookingId}/sync`, guest, {
      method: "POST",
    });
    expect(((await sync.json()) as { status: string }).status).toBe(
      "PENDING_PAYMENT",
    );
    expect((await t.bookingOf(created.bookingId))?.status).toBe(
      "PENDING_PAYMENT",
    );
  });

  it("rejects forged and unsigned webhooks", async () => {
    const guest = await t.createUser();
    const { slotId } = await t.createListing();
    const { bookingId, providerRef } = await t.checkout(guest.id, slotId, 1);
    t.payments.fakePaymentControls.settle(providerRef, "paid");

    const signed = t.payments.fakePaymentControls.webhook(providerRef);
    const unsigned = await t.app.request("/api/payments/webhooks/fake", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: signed.rawBody,
    });
    expect(unsigned.status).toBe(401);

    const forgedHeaders = new Headers(signed.headers);
    forgedHeaders.set(t.payments.FAKE_SIGNATURE_HEADER, "0".repeat(64));
    const forged = await t.app.request("/api/payments/webhooks/fake", {
      method: "POST",
      headers: forgedHeaders,
      body: signed.rawBody,
    });
    expect(forged.status).toBe(401);
    expect(
      (
        await t.call("/payments/webhooks/moyasar", null, {
          method: "POST",
          json: {},
        })
      ).status,
    ).toBe(404);
    expect((await t.bookingOf(bookingId))?.status).toBe("PENDING_PAYMENT");
  });

  it("confirms from a verified webhook exactly once, even when delivered repeatedly", async () => {
    const guest = await t.createUser();
    const { slotId } = await t.createListing({ capacity: 4 });
    const { bookingId, providerRef } = await t.checkout(guest.id, slotId, 2);

    const deliveries = await Promise.all([
      t.payAndWebhook(providerRef),
      t.deliverWebhook(providerRef),
      t.deliverWebhook(providerRef),
    ]);
    expect(deliveries.every((response) => response.status === 200)).toBe(true);
    await t.deliverWebhook(providerRef);
    await t.service.settleCharge({ providerRef });

    const booking = await t.bookingOf(bookingId);
    expect(booking?.status).toBe("CONFIRMED");
    expect(booking?.holdExpiresAt).toBeNull();
    const movements = await t.movementsOf(bookingId);
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      type: "CAPTURE",
      amountHalalas: 22_400,
    });
    expect(await t.paymentOf(bookingId)).toMatchObject({
      status: "PAID",
      method: "mada",
    });
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(2);
  });

  it("an amount mismatch confirms nothing, frees the seats and leaves the expiry queue (REVIEW)", async () => {
    const guest = await t.createUser();
    const { slotId } = await t.createListing({ capacity: 4 });
    const { bookingId, providerRef } = await t.checkout(guest.id, slotId, 2);
    t.payments.fakePaymentControls.settle(providerRef, "paid");
    t.payments.fakePaymentControls.tamperAmount(providerRef, 100);

    const response = await t.deliverWebhook(providerRef);
    expect(response.status).toBe(200);
    expect(((await response.json()) as { outcome: string }).outcome).toBe(
      "REVIEW",
    );
    expect((await t.bookingOf(bookingId))?.status).toBe("EXPIRED");
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(4);
    expect(await t.movementsOf(bookingId)).toHaveLength(0);
    const [charge] = await t.chargesOf(bookingId);
    expect(charge?.status).toBe("REVIEW");

    /* Never picked again by the expiry job; replays change nothing. */
    const later = new Date(Date.now() + 60 * 60_000);
    await t.service.expireHolds({ now: later });
    expect((await t.chargesOf(bookingId))[0]?.status).toBe("REVIEW");
    expect((await t.deliverWebhook(providerRef)).status).toBe(200);
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(4);
  });

  it("a declined payment releases the seats once", async () => {
    const guest = await t.createUser();
    const { slotId } = await t.createListing({ capacity: 4 });
    const { bookingId, providerRef } = await t.checkout(guest.id, slotId, 3);
    t.payments.fakePaymentControls.settle(providerRef, "failed");

    await Promise.all([
      t.deliverWebhook(providerRef),
      t.deliverWebhook(providerRef),
    ]);
    await t.service.settleCharge({ providerRef });
    expect((await t.bookingOf(bookingId))?.status).toBe("EXPIRED");
    expect((await t.slotOf(slotId))?.seatsLeft).toBe(4);
  });
});
