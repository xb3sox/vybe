/**
 * Host area on a REAL Postgres database (`<DATABASE_URL db>_test_hostlist`):
 * who may enter, and the listing wizard with its status flow.
 * Never weaken these.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { completeFields, setupHostTest } from "./host-fixtures";

import type { HostTest } from "./host-fixtures";

vi.mock("@workspace/email/server", () => ({
  sendEmail: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

const TIMEOUT = 180_000;
let t: HostTest;

beforeAll(async () => {
  t = await setupHostTest("hostlist");
}, TIMEOUT);

afterAll(async () => {
  await t?.cleanup();
});

const json = async <T>(response: Response) => (await response.json()) as T;

describe("access", () => {
  it("keeps guests, unverified hosts and strangers out", async () => {
    const guest = await t.signIn();
    const unverifiedHost = await t.signInUnverified("HOST");

    for (const path of [
      "/host/overview",
      "/host/listings",
      "/host/slots",
      "/host/bookings",
      "/payouts",
    ]) {
      expect((await t.hostCall(path, null)).status).toBe(401);
      expect((await t.hostCall(path, guest)).status).toBe(403);
    }

    const create = { titleAr: "تجربة", category: "FOOD", city: "Riyadh" };
    expect(
      (await t.hostCall("/host/listings", guest, { json: create })).status,
    ).toBe(403);
    /* A host who has not verified their email may look, not write. */
    expect((await t.hostCall("/host/listings", unverifiedHost)).status).toBe(
      200,
    );
    expect(
      (await t.hostCall("/host/listings", unverifiedHost, { json: create }))
        .status,
    ).toBe(403);
  });

  it("answers 404 for another host's listing, session and booking", async () => {
    const owner = await t.signIn({ role: "HOST" });
    const other = await t.signIn({ role: "HOST" });
    const draft = await t.draftListing(owner);
    const { slotId, bookingId } = await t.startedBooking(owner.id);
    const future = await t.createListing({ hostId: owner.id });

    const attempts: [string, { method?: string; json?: unknown }][] = [
      [`/host/listings/${draft.id}`, {}],
      [
        `/host/listings/${draft.id}`,
        { method: "PATCH", json: { titleAr: "مسروق", version: draft.version } },
      ],
      [`/host/listings/${draft.id}/submit`, { json: { version: 2 } }],
      [`/host/listings/${draft.id}`, { method: "DELETE" }],
      [
        "/host/slots",
        {
          json: {
            experienceId: draft.id,
            date: "2030-01-04",
            time: "18:00",
            capacity: 4,
          },
        },
      ],
      [`/host/slots/${slotId}`, { method: "PATCH", json: { capacity: 3 } }],
      [
        `/host/slots/${future.slotId}/cancel`,
        { json: { reason: "not my session" } },
      ],
      [`/host/bookings/${bookingId}`, {}],
      [`/host/bookings/${bookingId}/complete`, { method: "POST" }],
      [`/host/bookings/${bookingId}/cancel`, { json: { reason: "not mine" } }],
    ];
    for (const [path, init] of attempts) {
      const response = await t.hostCall(path, other, init);
      expect(`${path} ${response.status}`).toBe(`${path} 404`);
    }

    expect((await t.slotOf(future.slotId))?.status).toBe("OPEN");
    expect((await t.bookingOf(bookingId))?.status).toBe("CONFIRMED");
    expect(
      await json<unknown[]>(await t.hostCall("/host/listings", other)),
    ).toEqual([]);
  });
});

describe("listing wizard", () => {
  it("autosaves a draft, validates on submit and guards the version", async () => {
    const host = await t.signIn({ role: "HOST" });
    const created = await t.hostCall("/host/listings", host, {
      json: { titleAr: "ورشة خط عربي", category: "ARTS", city: "Jeddah" },
    });
    expect(created.status).toBe(201);
    const draft = await json<{
      id: string;
      version: number;
      status: string;
      issues: string[];
    }>(created);
    expect(draft.status).toBe("DRAFT");
    expect(draft.issues).toEqual(
      expect.arrayContaining(["titleEn", "descriptionAr", "images"]),
    );

    /* Incomplete: review is refused, and the draft is not public. */
    const early = await t.hostCall(`/host/listings/${draft.id}/submit`, host, {
      json: { version: draft.version },
    });
    expect(early.status).toBe(422);
    expect((await json<{ code: string }>(early)).code).toBe(
      "host:error.listingIncomplete",
    );

    /* Bad values never reach the row. */
    for (const patch of [
      { priceHalalas: 12.5 },
      { priceHalalas: -1 },
      { minGuests: 0 },
      { category: "NIGHTLIFE" },
      { city: "Atlantis" },
      { cancellationPolicy: "STRICT" },
      { images: ["https://evil.example/x.png"] },
    ]) {
      const response = await t.hostCall(`/host/listings/${draft.id}`, host, {
        method: "PATCH",
        json: { ...patch, version: draft.version },
      });
      expect(`${JSON.stringify(patch)} ${response.status}`).toContain(" 422");
    }

    const key = await t.uploadKey(host);
    const saved = await t.hostCall(`/host/listings/${draft.id}`, host, {
      method: "PATCH",
      json: { ...completeFields([key]), version: draft.version },
    });
    expect(saved.status).toBe(200);
    const complete = await json<{ version: number; issues: string[] }>(saved);
    expect(complete.issues).toEqual([]);
    expect(complete.version).toBe(draft.version + 1);

    /* A save that read an older version loses. */
    const stale = await t.hostCall(`/host/listings/${draft.id}`, host, {
      method: "PATCH",
      json: { titleEn: "Old tab", version: draft.version },
    });
    expect(stale.status).toBe(409);

    /* Max below min is caught at submit. */
    const lopsided = await json<{ version: number }>(
      await t.hostCall(`/host/listings/${draft.id}`, host, {
        method: "PATCH",
        json: { minGuests: 9, version: complete.version },
      }),
    );
    expect(
      (
        await t.hostCall(`/host/listings/${draft.id}/submit`, host, {
          json: { version: lopsided.version },
        })
      ).status,
    ).toBe(422);
  });

  it("moves DRAFT → PENDING → APPROVED, and an edit goes back to review", async () => {
    const host = await t.signIn({ role: "HOST" });
    const draft = await t.draftListing(host);
    const path = `/host/listings/${draft.id}`;

    const submitted = await t.hostCall(`${path}/submit`, host, {
      json: { version: draft.version },
    });
    expect(submitted.status).toBe(200);
    const pending = await json<{
      status: string;
      slug: string;
      version: number;
    }>(submitted);
    expect(pending.status).toBe("PENDING");
    expect(pending.slug).toMatch(/^dinner-under-the-stars-[0-9a-f]{8}$/);
    expect(
      (
        await t.hostCall(`${path}/submit`, host, {
          json: { version: pending.version },
        })
      ).status,
    ).toBe(409);

    /* A host can never approve their own listing: pause/resume needs APPROVED. */
    expect(
      (
        await t.hostCall(`${path}/pause`, host, {
          json: { paused: false, version: pending.version },
        })
      ).status,
    ).toBe(409);

    /* Admin approves and features it (admin slice). */
    await t.db
      .update(t.schema.experience)
      .set({ status: "APPROVED", publishedAt: new Date(), featured: true })
      .where(t.orm.eq(t.schema.experience.id, draft.id));

    /* An incomplete edit of a live listing is refused outright… */
    const broken = await t.hostCall(path, host, {
      method: "PATCH",
      json: { descriptionEn: "Too short", version: pending.version },
    });
    expect(broken.status).toBe(422);
    /* …a complete one is saved and waits for review again. */
    const edited = await t.hostCall(path, host, {
      method: "PATCH",
      json: { priceHalalas: 30_000, version: pending.version },
    });
    expect(edited.status).toBe(200);
    const again = await json<{ status: string; version: number }>(edited);
    expect(again.status).toBe("PENDING");
    /* Edited content leaves the featured set: a later approval does not re-feature it (#129). */
    const [stored] = await t.db
      .select({ featured: t.schema.experience.featured })
      .from(t.schema.experience)
      .where(t.orm.eq(t.schema.experience.id, draft.id));
    expect(stored?.featured).toBe(false);

    /* Rejected → edit freely → resubmit. */
    await t.db
      .update(t.schema.experience)
      .set({ status: "REJECTED", rejectionNote: "Add a clearer photo" })
      .where(t.orm.eq(t.schema.experience.id, draft.id));
    const fixed = await json<{ status: string; version: number }>(
      await t.hostCall(path, host, {
        method: "PATCH",
        json: { taglineEn: "Now clearer", version: again.version },
      }),
    );
    expect(fixed.status).toBe("REJECTED");
    const resubmitted = await json<{ status: string }>(
      await t.hostCall(`${path}/submit`, host, {
        json: { version: fixed.version },
      }),
    );
    expect(resubmitted.status).toBe("PENDING");
  });

  it("pauses and resumes a live listing, but never lifts an admin lock", async () => {
    const host = await t.signIn({ role: "HOST" });
    const { experienceId, slotId } = await t.createListing({ hostId: host.id });
    const path = `/host/listings/${experienceId}/pause`;
    const version = async () =>
      (
        await json<{ version: number }>(
          await t.hostCall(`/host/listings/${experienceId}`, host),
        )
      ).version;

    /* A confirmed upcoming booking blocks the pause. */
    const booked = await t.confirmedBooking(slotId, 2);
    expect(
      (
        await t.hostCall(path, host, {
          json: { paused: true, version: await version() },
        })
      ).status,
    ).toBe(409);
    await t.service.cancelBooking({
      bookingId: booked.bookingId,
      actor: { id: host.id, role: "HOST" },
    });

    const paused = await t.hostCall(path, host, {
      json: { paused: true, version: await version() },
    });
    expect((await json<{ status: string }>(paused)).status).toBe("PAUSED");

    await t.db
      .update(t.schema.experience)
      .set({ suspendedByAdmin: true })
      .where(t.orm.eq(t.schema.experience.id, experienceId));
    const locked = await t.hostCall(path, host, {
      json: { paused: false, version: await version() },
    });
    expect(locked.status).toBe(403);

    await t.db
      .update(t.schema.experience)
      .set({ suspendedByAdmin: false })
      .where(t.orm.eq(t.schema.experience.id, experienceId));
    const resumed = await t.hostCall(path, host, {
      json: { paused: false, version: await version() },
    });
    expect((await json<{ status: string }>(resumed)).status).toBe("APPROVED");
  });

  it("deletes a draft with its photos, never a submitted listing", async () => {
    const host = await t.signIn({ role: "HOST" });
    const draft = await t.draftListing(host);
    const [key] = draft.fields.images;
    expect((await t.hostCall(`/uploads/${key}`, null)).status).toBe(200);

    expect(
      (
        await t.hostCall(`/host/listings/${draft.id}`, host, {
          method: "DELETE",
        })
      ).status,
    ).toBe(200);
    expect((await t.hostCall(`/uploads/${key}`, null)).status).toBe(404);

    const live = await t.createListing({ hostId: host.id });
    expect(
      (
        await t.hostCall(`/host/listings/${live.experienceId}`, host, {
          method: "DELETE",
        })
      ).status,
    ).toBe(409);
  });
});
