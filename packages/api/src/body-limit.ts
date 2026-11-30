import { createMiddleware } from "hono/factory";

import type { Context } from "hono";

/**
 * Request body cap for the JSON API (replaces `hono/body-limit`).
 *
 * Hono's version re-reads a body without `Content-Length` (DELETE from browsers, chunked
 * uploads, and Next's empty body stream on PUT/POST) into `new Request(c.req.raw, { body })`.
 * Under Next the incoming request is not one Node's `Request` constructor recognises, so that
 * line threw "Failed to parse URL from [object Request]" and every such call answered 500.
 *
 * Here:
 * - no body stream, GET or HEAD → nothing to check;
 * - a declared `Content-Length` (without `Transfer-Encoding`) → checked up front, the body
 *   stream is left untouched;
 * - otherwise the stream is read with a running count and stops at the cap. The request is
 *   then rebuilt from its URL and init (never from the request object), with the bytes read
 *   or with no body at all when it was empty.
 */
export const bodyLimit = ({
  maxSize,
  onError,
}: {
  readonly maxSize: number;
  readonly onError: (c: Context) => Response | Promise<Response>;
}) =>
  createMiddleware(async (c, next) => {
    const raw = c.req.raw;
    if (!raw.body || raw.method === "GET" || raw.method === "HEAD") {
      return next();
    }

    const declared = raw.headers.get("content-length");
    if (declared !== null && !raw.headers.has("transfer-encoding")) {
      const length = Number(declared);
      if (!Number.isSafeInteger(length) || length < 0 || length > maxSize) {
        return onError(c);
      }
      return next();
    }

    const reader = raw.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxSize) {
        await reader.cancel().catch(() => undefined);
        return onError(c);
      }
      chunks.push(value);
    }

    const body = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }

    const headers = new Headers(raw.headers);
    headers.delete("transfer-encoding");

    c.req.raw = new Request(raw.url, {
      method: raw.method,
      headers,
      body: size > 0 ? body : null,
      signal: raw.signal,
    });

    return next();
  });
