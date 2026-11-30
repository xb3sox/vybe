import { Hono } from "hono";
import { bodyLimit as honoBodyLimit } from "hono/body-limit";
import { describe, expect, it } from "vitest";

import { bodyLimit } from "../body-limit";

import type { MiddlewareHandler } from "hono";

const MAX = 1024;
const URL_BASE = "http://localhost/api/thing";

const appWith = (limit: MiddlewareHandler) =>
  new Hono()
    .use(limit)
    .put("/api/thing", (c) => c.json({ ok: true }))
    .delete("/api/thing", (c) => c.json({ ok: true }))
    .post("/api/thing", async (c) => {
      try {
        return c.json({ got: await c.req.json<unknown>() });
      } catch {
        return c.json({ error: "malformed" }, 400);
      }
    });

const ours = appWith(
  bodyLimit({
    maxSize: MAX,
    onError: (c) => c.json({ code: "too-large" }, 413),
  }),
);

/** A body stream with no `Content-Length`, the way Next hands body-less PUT/POST and chunked bodies over. */
const streamOf = (...chunks: Uint8Array[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });

const streamed = (method: string, ...chunks: Uint8Array[]) =>
  new Request(URL_BASE, {
    method,
    body: streamOf(...chunks),
    headers: { "content-type": "application/json" },
    duplex: "half",
  } as RequestInit);

/*
 * Under Next the incoming request is not a `Request` Node's constructor recognises, so
 * `new Request(incoming, init)` throws "Failed to parse URL from [object Request]". A proxy
 * over a real request reproduces that: every read works, the brand check does not.
 */
const foreign = (request: Request) =>
  new Proxy(request, {
    get: (target, key) => {
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

const encode = (text: string) => new TextEncoder().encode(text);

describe("JSON body limit", () => {
  it("lets body-less PUT and DELETE through, also as a foreign (Next) request", async () => {
    for (const method of ["PUT", "DELETE"]) {
      expect((await ours.request(URL_BASE, { method })).status).toBe(200);
      expect((await ours.fetch(foreign(streamed(method)))).status).toBe(200);
    }
  });

  it("is the reason the old middleware answered 500 (regression guard for the test itself)", async () => {
    const old = appWith(honoBodyLimit({ maxSize: MAX }));
    old.onError((_error, c) => c.json({ crashed: true }, 500));

    expect((await old.fetch(foreign(streamed("PUT")))).status).toBe(500);
  });

  it("rejects a declared Content-Length over the cap with 413", async () => {
    const response = await ours.request(URL_BASE, {
      method: "POST",
      body: "x".repeat(MAX + 1),
      headers: { "content-type": "application/json" },
    });

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ code: "too-large" });
  });

  it("rejects an oversized streamed body without Content-Length with 413", async () => {
    const half = new Uint8Array(MAX / 2 + 1).fill(32);
    const response = await ours.fetch(
      foreign(streamed("POST", half, half, half)),
    );

    expect(response.status).toBe(413);
  });

  it("passes a small streamed body on intact", async () => {
    const response = await ours.fetch(
      foreign(streamed("POST", encode('{"a":'), encode("1}"))),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ got: { a: 1 } });
  });

  it("still lets the handler answer 400 for malformed JSON", async () => {
    const response = await ours.fetch(
      foreign(streamed("POST", encode("{not json"))),
    );

    expect(response.status).toBe(400);
  });
});
