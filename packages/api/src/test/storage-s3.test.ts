/**
 * The S3 storage driver (`modules/uploads/storage.ts`, through the kit's
 * presigned URLs) against an in-process fake S3: a tiny HTTP server that
 * checks every presigned request the way S3 does (SigV4 query signature,
 * expiry, signed content-type / content-length on uploads) and keeps objects
 * in memory. No network, no real credentials, no new dependencies.
 * Never weaken these.
 */
import { createHash, createHmac } from "node:crypto";
import { createServer } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/* Fake, test-only values: the fake server checks signatures against them. */
const BUCKET = "vybe-test-bucket";
const REGION = "me-south-1";
const ACCESS_KEY = "TESTACCESSKEY0000000";
const SECRET_KEY = "test-secret-key-for-the-fake-s3-only";

interface StoredObject {
  body: Buffer;
  contentType: string;
}

const objects = new Map<string, StoredObject>();
const requests: { method: string; key: string; signed: string[] }[] = [];
let failWith: number | null = null;
let server: Server;
let endpoint = "";

/* ---------- SigV4 (presigned query) verification, as S3 does it ---------- */

const sha256 = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
const hmac = (key: string | Buffer, value: string) =>
  createHmac("sha256", key).update(value).digest();
/** RFC 3986 encoding (encodeURIComponent leaves !'()* alone). */
const encode = (value: string) =>
  encodeURIComponent(value).replaceAll(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

const verifyPresigned = (request: IncomingMessage, url: URL) => {
  const query = url.searchParams;
  const signature = query.get("X-Amz-Signature");
  const credential = query.get("X-Amz-Credential") ?? "";
  const amzDate = query.get("X-Amz-Date") ?? "";
  const expires = Number(query.get("X-Amz-Expires"));
  const signedHeaders = (query.get("X-Amz-SignedHeaders") ?? "").split(";");
  const [accessKey, day, region, service, terminal] = credential.split("/");

  if (
    query.get("X-Amz-Algorithm") !== "AWS4-HMAC-SHA256" ||
    !signature ||
    accessKey !== ACCESS_KEY ||
    region !== REGION ||
    service !== "s3" ||
    terminal !== "aws4_request" ||
    !signedHeaders.includes("host")
  ) {
    return { ok: false, signedHeaders };
  }

  const signedAt = Date.parse(
    amzDate.replace(
      /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,
      "$1-$2-$3T$4:$5:$6Z",
    ),
  );
  if (!Number.isFinite(signedAt) || Date.now() > signedAt + expires * 1000) {
    return { ok: false, signedHeaders };
  }

  const canonicalQuery = [...query.entries()]
    .filter(([name]) => name !== "X-Amz-Signature")
    .map(([name, value]) => [encode(name), encode(value)] as const)
    .sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : 1) : a < b ? -1 : 1))
    .map(([name, value]) => `${name}=${value}`)
    .join("&");
  const canonicalHeaders = signedHeaders
    .map((name) => {
      const value = request.headers[name];
      const text = Array.isArray(value) ? value.join(",") : (value ?? "");
      return `${name}:${text.trim()}\n`;
    })
    .join("");
  const canonicalRequest = [
    request.method,
    url.pathname,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders.join(";"),
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const scope = `${day}/${region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256(canonicalRequest),
  ].join("\n");
  const key = hmac(
    hmac(hmac(hmac(`AWS4${SECRET_KEY}`, day ?? ""), region ?? ""), "s3"),
    "aws4_request",
  );
  const expected = createHmac("sha256", key).update(stringToSign).digest("hex");

  return { ok: expected === signature, signedHeaders };
};

const s3Error = (response: ServerResponse, status: number, code: string) => {
  response.writeHead(status, { "content-type": "application/xml" });
  response.end(`<?xml version="1.0"?><Error><Code>${code}</Code></Error>`);
};

const handle = async (request: IncomingMessage, response: ServerResponse) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const body = Buffer.concat(chunks);

  const url = new URL(request.url ?? "/", "http://fake-s3.local");
  /* Path-style (the kit sets forcePathStyle): /<bucket>/<key>. */
  const [, bucket, ...rest] = url.pathname.split("/");
  const key = rest.map(decodeURIComponent).join("/");
  const { ok, signedHeaders } = verifyPresigned(request, url);
  requests.push({ method: request.method ?? "", key, signed: signedHeaders });

  if (failWith) return s3Error(response, failWith, "InternalError");
  if (bucket !== BUCKET) return s3Error(response, 404, "NoSuchBucket");
  if (!ok) return s3Error(response, 403, "SignatureDoesNotMatch");

  switch (request.method) {
    case "PUT": {
      if (body.byteLength !== Number(request.headers["content-length"])) {
        return s3Error(response, 400, "IncompleteBody");
      }
      objects.set(key, {
        body,
        contentType: request.headers["content-type"] ?? "",
      });
      response.writeHead(200, { etag: `"${sha256(body)}"` });
      return response.end();
    }
    case "GET":
    case "HEAD": {
      const object = objects.get(key);
      if (!object) return s3Error(response, 404, "NoSuchKey");
      response.writeHead(200, {
        "content-type": object.contentType,
        "content-length": object.body.byteLength,
      });
      return response.end(request.method === "GET" ? object.body : undefined);
    }
    case "DELETE": {
      /* S3 answers 204 whether or not the object existed. */
      objects.delete(key);
      response.writeHead(204);
      return response.end();
    }
    default: {
      return s3Error(response, 405, "MethodNotAllowed");
    }
  }
};

let storage: typeof import("../modules/uploads/storage");

beforeAll(async () => {
  server = createServer((request, response) => {
    void handle(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  Object.assign(process.env, {
    SKIP_ENV_VALIDATION: "1",
    NODE_ENV: "test",
    STORAGE_DRIVER: "s3",
    S3_BUCKET: BUCKET,
    S3_REGION: REGION,
    S3_ENDPOINT: endpoint,
    S3_ACCESS_KEY_ID: ACCESS_KEY,
    S3_SECRET_ACCESS_KEY: SECRET_KEY,
  });
  storage = await import("../modules/uploads/storage");
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

const KEY = "listings/abcdefghijklmnopqrstuv.webp";
const AVATAR = "avatars/user_123/0f8c1c58-1f9c-4a52-9a43-5a3b2f6f6a10.png";
const BYTES = Buffer.from(
  "RIFF\u0000\u0000\u0000\u0000WEBPVP8 fake-image-bytes",
);

/** Every storage failure reaches the client as the same translated 502. */
const STORAGE_ERROR = { status: 502, code: "host:error.storageUnavailable" };

describe("S3 storage driver", () => {
  it("is the driver chosen by STORAGE_DRIVER=s3 with a bucket", () => {
    expect(storage.getObjectStore().name).toBe("s3");
  });

  it("puts an object with a signed content type and length, then gets it back", async () => {
    const store = storage.getObjectStore();
    await store.put(KEY, BYTES, "image/webp");

    expect(objects.get(KEY)).toEqual({
      body: BYTES,
      contentType: "image/webp",
    });
    const put = [...requests]
      .reverse()
      .find((request) => request.method === "PUT");
    /* The presigned upload binds the declared type and size (no other payload fits). */
    expect(put?.signed).toEqual(
      expect.arrayContaining(["content-type", "content-length", "host"]),
    );

    expect(await store.get(KEY)).toEqual(BYTES);
  });

  it("answers null for a missing object and deletes idempotently", async () => {
    const store = storage.getObjectStore();
    expect(await store.get("listings/missingmissingmissing.webp")).toBeNull();

    await store.delete(KEY);
    expect(objects.has(KEY)).toBe(false);
    expect(await store.get(KEY)).toBeNull();
    /* Deleting again (S3 says 204) is fine. */
    await expect(store.delete(KEY)).resolves.toBeUndefined();
  });

  it("deletes profile photos (kit avatar keys) through the same bucket", async () => {
    objects.set(AVATAR, { body: BYTES, contentType: "image/png" });
    await storage.deleteAvatarObject(AVATAR);
    expect(objects.has(AVATAR)).toBe(false);
  });

  it("never sends a key it did not generate", async () => {
    const store = storage.getObjectStore();
    const before = requests.length;
    for (const key of ["../etc/passwd", "listings/x.webp", "a/b/c.webp"]) {
      await expect(store.get(key)).rejects.toMatchObject({ status: 404 });
    }
    expect(requests.length).toBe(before);
  });

  it("turns S3 errors into a translated 502 (put, get, delete)", async () => {
    const store = storage.getObjectStore();
    failWith = 500;
    try {
      await expect(store.put(KEY, BYTES, "image/webp")).rejects.toMatchObject(
        STORAGE_ERROR,
      );
      await expect(store.get(KEY)).rejects.toMatchObject(STORAGE_ERROR);
      await expect(store.delete(KEY)).rejects.toMatchObject(STORAGE_ERROR);
    } finally {
      failWith = null;
    }
  });

  it("turns an unreachable bucket into the same 502, not a crash", async () => {
    const store = storage.getObjectStore();
    await new Promise((resolve) => server.close(resolve));
    try {
      await expect(store.put(KEY, BYTES, "image/webp")).rejects.toMatchObject(
        STORAGE_ERROR,
      );
      await expect(store.get(KEY)).rejects.toMatchObject(STORAGE_ERROR);
      await expect(store.delete(KEY)).rejects.toMatchObject(STORAGE_ERROR);
      await expect(storage.deleteAvatarObject(AVATAR)).rejects.toMatchObject(
        STORAGE_ERROR,
      );
    } finally {
      const port = Number(new URL(endpoint).port);
      server = createServer((request, response) => {
        void handle(request, response);
      });
      await new Promise<void>((resolve) =>
        server.listen(port, "127.0.0.1", resolve),
      );
    }
  });
});
