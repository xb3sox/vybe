import "server-only";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { db } from "./db";

// [B-1/G-1] No hardcoded fallback: AUTH_SECRET must exist and be >=32 chars
// for HS256. Enforced lazily on first sign/verify use instead of at module
// import — `next build` imports every route module (page-data collection) but
// never signs or verifies, so a fresh deploy clone without .env completes its
// build. Runtime stays fail-closed: scripts/preflight.ts guarantees the secret
// before `next start` boots, and if it is missing anyway every auth operation
// throws (no silent fallback, no forged-token surface).
const MIN_SECRET_LEN = 32;
// [R35-S3] defense-in-depth, mirroring preflight's [R5-D-1] placeholder
// blocklist: the .env.example template value is publicly committed, so a
// verbatim copy must never be accepted as the live signing key even on launch
// paths that bypass preflight (raw `next start`). Preflight still self-heals;
// this layer only fails closed.
const PLACEHOLDER_SECRET_RE = /change-me|placeholder|example|paste-result/i;
function getSecretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < MIN_SECRET_LEN || PLACEHOLDER_SECRET_RE.test(secret))
    throw new Error("AUTH_SECRET env var (>=32 chars, non-placeholder) is required");
  return new TextEncoder().encode(secret);
}
export const SESSION_COOKIE = "vybe_session";
const SESSION_DAYS = 7;

export async function hashPassword(pw: string): Promise<string> {
  // [A3-6] cost 12 — only affects new hashes; bcrypt.compare is cost-agnostic
  return bcrypt.hash(pw, 12);
}

export async function verifyPassword(pw: string, hash: string): Promise<boolean> {
  return bcrypt.compare(pw, hash);
}

// [W1-5] password-reset token hashing — the raw token (256-bit CSPRNG hex that
// rides in the reset link) is never stored: only this SHA-256 digest, so a DB
// leak cannot be replayed against any account.
export function hashResetToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

// tokenVersion is embedded in the JWT so sessions can be revoked server-side
// [B-4]: bumping user.tokenVersion invalidates every token issued before it.
export async function createSession(userId: string, tokenVersion: number): Promise<void> {
  const token = await new SignJWT({ sub: userId, ver: tokenVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(getSecretKey());
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    // [B-2/G-4] Only force the Secure flag over HTTPS in production; dev runs on http://localhost
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * SESSION_DAYS,
  });
}

export async function clearSession(): Promise<void> {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

// [A5-L9/R65] sliding renewal at half-life on the app boot surface
// (/api/auth/me is called on every VybeApp mount → active users never hit the
// 7d wall; inactive users re-auth). Best-effort: a failed renewal is invisible
// (the current token stays valid until its own exp).
export async function maybeSlideSession(
  userId: string,
  tokenVersion: number,
  rawToken: string
): Promise<boolean> {
  try {
    // jwtVerify reuses the signing secret — signature + exp re-validate here,
    // and the caller's getSessionUser already gated ver against the DB row,
    // so only a live, matching token ever reaches the re-mint below.
    const { payload } = await jwtVerify(rawToken, getSecretKey());
    if (payload.sub !== userId || payload.ver !== tokenVersion) return false;
    const expMs = typeof payload.exp === "number" ? payload.exp * 1000 : 0;
    if (!expMs) return false;
    if (expMs - Date.now() >= (SESSION_DAYS * 86_400_000) / 2) return false;
    // createSession re-signs a FRESH 7d token and resets the cookie maxAge,
    // preserving sub + ver exactly (a stale tokenVersion can never reach here —
    // jwtVerify against the DB row already failed first in getSessionUser).
    await createSession(userId, tokenVersion);
    return true;
  } catch {
    return false;
  }
}

async function verifySessionToken(
  token: string
): Promise<{ id: string; ver: number } | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    const id = (payload.sub as string) || "";
    if (!id) return null;
    return { id, ver: typeof payload.ver === "number" ? payload.ver : 0 };
  } catch {
    return null;
  }
}

export async function getSessionUser() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await verifySessionToken(token);
  if (!session) return null;
  // [B13] a session-store (DB) failure must NOT masquerade as "signed out" —
  // let it propagate so callers like /api/auth/me can answer 503 instead of
  // ok(null). Unknown users and stale tokenVersions still return null below.
  const user = await db.user.findUnique({ where: { id: session.id } });
  if (!user) return null;
  // [B-4] tokenVersion revocation: a token issued before the user's current
  // tokenVersion (e.g. one left over from before a logout) is invalid immediately.
  if (session.ver !== user.tokenVersion) return null;
  return user;
}

export async function requireUser() {
  const user = await getSessionUser();
  if (!user) throw new AuthError("You need to sign in to continue");
  if (user.status === "SUSPENDED")
    throw new AuthError("Your account is suspended. Contact support.", 403);
  return user;
}

export async function requireRole(...roles: string[]) {
  const user = await requireUser();
  // [R5-D-5] role check is strict: the former `isHost` bypass let any
  // isHost=true user pass a requireRole("HOST") gate regardless of their
  // role — a latent AuthZ footgun with zero legitimate callers (verified
  // round-5 audit: all callers check ADMIN; host surfaces use requireUser +
  // isHost/role checks inline). Host membership is expressed via the role
  // column (HOST | BUSINESS), never the boolean alone.
  if (!roles.includes(user.role))
    throw new AuthError("You do not have permission to do that", 403);
  return user;
}

// [F10] shared predicate for the host gates: same rule as the [R5-D-5] note
// above requireRole — host membership is expressed via the role column
// (HOST | BUSINESS), never the isHost boolean alone.
export function isHostRole(role: string): boolean {
  return role === "HOST" || role === "BUSINESS";
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}
