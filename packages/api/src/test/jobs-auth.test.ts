/**
 * Cron auth for /api/jobs: missing or wrong secret is a 401, and an UNSET secret
 * closes the route (fail closed). No database needed.
 */
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

const secret = vi.hoisted(() => {
  /* No real environment in CI: skip validation, the secret is mocked below. */
  process.env.SKIP_ENV_VALIDATION = "1";
  return { value: undefined as string | undefined };
});

vi.mock("@workspace/payments/env", () => ({
  env: {
    get CRON_SECRET() {
      return secret.value;
    },
  },
}));

const buildApp = async () => {
  const { requireJobsSecret } = await import("../modules/jobs/auth");
  const { onError } = await import("../utils/on-error");
  return new Hono<{ Variables: { locale: string } }>()
    .get("/run", requireJobsSecret, (c) => c.json({ ok: true }))
    .onError(onError);
};

const call = async (authorization?: string) => {
  const app = await buildApp();
  return app.request("/run", {
    headers: authorization ? { authorization } : {},
  });
};

afterEach(() => {
  secret.value = undefined;
});

describe("jobs secret", () => {
  it("is closed when CRON_SECRET is not set, even for an empty bearer", async () => {
    secret.value = undefined;
    expect((await call()).status).toBe(401);
    expect((await call("Bearer ")).status).toBe(401);
    expect((await call("Bearer anything")).status).toBe(401);
  });

  it("is closed when CRON_SECRET is an empty string", async () => {
    secret.value = "";
    expect((await call("Bearer ")).status).toBe(401);
  });

  it("rejects a missing, malformed or wrong secret", async () => {
    secret.value = "s3cret-value-0123456789";
    expect((await call()).status).toBe(401);
    expect((await call("s3cret-value-0123456789")).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect((await call("Bearer s3cret-value-012345678")).status).toBe(401);
    expect((await call("Bearer s3cret-value-0123456789x")).status).toBe(401);
  });

  it("accepts the right secret", async () => {
    secret.value = "s3cret-value-0123456789";
    expect((await call("Bearer s3cret-value-0123456789")).status).toBe(200);
  });
});
