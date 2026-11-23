import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fail, handleError, ok, rateLimit } from "@/lib/api-helpers";
import { isHostRole, requireUser } from "@/lib/auth";

// ---------- POST /api/uploads — host-gated first-party image storage --------
// [R25] the audit's P1: hosts could not upload photos — the wizard offered 17
// preset stock images or paste-an-URL only, which blocks real hosts and
// structurally encourages inauthentic listings. This route stores images the
// host actually took on their own device under db/uploads/<uuid>.<ext> and
// returns a relative /api/uploads/<id> URL the listing schemas now accept.
//
// Hardening: session + host role required; per-host rate limit; 5MB ceiling;
// content sniffing decides the stored extension (the client-declared MIME is
// never trusted); ids are CSPRNG UUIDv4 so stored URLs are unguessable.
export const dynamic = "force-dynamic";

const UPLOAD_DIR = path.join(process.cwd(), "db", "uploads");
const MAX_BYTES = 5_000_000; // 5MB — generous for listing photos, cheap to store

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

/** magic-byte sniff — the authoritative type check; client MIME is advisory */
function sniffImageMime(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) return "image/png";
  // GIF: "GIF8"
  if (buf.toString("ascii", 0, 4) === "GIF8") return "image/gif";
  // WebP: "RIFF" .... "WEBP"
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP")
    return "image/webp";
  return null;
}

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    if (!isHostRole(user.role)) return fail("Only host accounts can upload images", 403);
    // 20 uploads/hour/host — listing galleries cap at 8 images, so this is
    // generous for real use while bounding disk churn
    const rl = rateLimit(`uploads:${user.id}`, 20, 3_600_000);
    if (!rl.allowed) {
      return fail("Too many uploads — try again later", 429, { "Retry-After": String(rl.retryIn) });
    }

    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return fail("Attach an image file in the 'file' field", 400);
    if (file.size === 0) return fail("The attached file is empty", 400);
    if (file.size > MAX_BYTES) return fail("Images must be 5 MB or smaller", 413);

    const buf = Buffer.from(await file.arrayBuffer());
    const mime = sniffImageMime(buf);
    if (!mime) return fail("Only JPEG, PNG, WebP or GIF images are supported", 415);

    const id = randomUUID();
    const ext = EXT_BY_MIME[mime];
    await mkdir(UPLOAD_DIR, { recursive: true });
    await writeFile(path.join(UPLOAD_DIR, `${id}.${ext}`), buf);

    return ok({ url: `/api/uploads/${id}`, mime, bytes: buf.length }, 201);
  } catch (e) {
    return handleError(e);
  }
}
