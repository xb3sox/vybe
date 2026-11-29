/**
 * Contact form allowance, against a REAL Postgres database
 * (`<DATABASE_URL db>_test_contact`, recreated empty on every run).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase } from "@workspace/db/testing";

import type * as Schema from "@workspace/db/schema";
import type { db as Db } from "@workspace/db/server";

const TIMEOUT = 120_000;

let db: typeof Db;
let schema: typeof Schema;
let contact: typeof import("../lib/contact");

beforeAll(async () => {
  const { url } = await createTestDatabase("contact");
  Object.assign(process.env, { DATABASE_URL: url, SKIP_ENV_VALIDATION: "1" });

  schema = await import("@workspace/db/schema");
  ({ db } = await import("@workspace/db/server"));
  contact = await import("../lib/contact");
}, TIMEOUT);

afterAll(async () => {
  await db.$client.end();
});

describe("contact form allowance", () => {
  it(
    "lets the hourly limit through, then refuses, per sender",
    async () => {
      const now = 1_800_000_000_000;
      const sender = { ip: "203.0.113.7" };

      for (let index = 0; index < contact.CONTACT_LIMIT; index += 1) {
        expect(await contact.consumeContactAllowance(sender, now + index)).toBe(
          true,
        );
      }
      expect(await contact.consumeContactAllowance(sender, now + 10)).toBe(
        false,
      );

      /* Another address, and a signed-in account, have their own allowance. */
      expect(
        await contact.consumeContactAllowance({ ip: "203.0.113.8" }, now),
      ).toBe(true);
      expect(
        await contact.consumeContactAllowance(
          { userId: "user_1", ip: "203.0.113.7" },
          now,
        ),
      ).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "opens a new window after an hour",
    async () => {
      const now = 1_800_000_000_000;
      const sender = { ip: "203.0.113.7" };

      expect(
        await contact.consumeContactAllowance(
          sender,
          now + contact.CONTACT_WINDOW_MS + 1,
        ),
      ).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "holds the limit under a parallel burst",
    async () => {
      const now = 1_800_000_000_000;
      const sender = { ip: "198.51.100.1" };
      const results = await Promise.all(
        Array.from({ length: contact.CONTACT_LIMIT + 4 }, () =>
          contact.consumeContactAllowance(sender, now),
        ),
      );

      expect(results.filter(Boolean)).toHaveLength(contact.CONTACT_LIMIT);
    },
    TIMEOUT,
  );

  it(
    "never stores the raw address",
    async () => {
      const rows = await db.select().from(schema.rateLimit);

      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(row.key.startsWith("contact:")).toBe(true);
        expect(row.key).not.toContain("203.0.113");
      }
    },
    TIMEOUT,
  );
});
