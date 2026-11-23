import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { fail } from "@/lib/api-helpers";

// ---------- GET /api/uploads/[id] — serve a first-party uploaded image ------
// [R25] companion of POST /api/uploads. The id is validated as a UUIDv4 shape
// before any filesystem access (no user input is ever joined into a path
// beyond that regex), and the stored extension decides Content-Type. The URL
// is content-addressed (UUID never changes), so it is cached immutably — the
// same cache contract preset CDN images effectively enjoy.
export const dynamic = "force-dynamic";

const UPLOAD_DIR = path.join(process.cwd(), "db", "uploads");

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// [R36/QA4-5] the old implementation readdir()'d the whole uploads directory
// on every request just to find one file; the probe set below mirrors exactly
// the extensions POST writes (EXT_BY_MIME in ../route.ts) — jpg/png/webp/gif —
// so the file is opened directly with identical behavior.
const STORED_EXTS = ["jpg", "png", "webp", "gif"] as const;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return fail("Not found", 404);

  for (const ext of STORED_EXTS) {
    const data = await readFile(path.join(UPLOAD_DIR, `${id}.${ext}`)).catch(() => null);
    if (!data) continue;
    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": MIME_BY_EXT[ext],
        "Content-Length": String(data.length),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline",
      },
    });
  }
  return fail("Not found", 404);
}
