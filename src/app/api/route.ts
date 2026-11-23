import { NextResponse } from "next/server";
import { db } from "@/lib/db";

/**
 * Health / liveness endpoint (public, unauthenticated, fast).
 *
 * Returns 200 even when the database check fails so container orchestrators
 * treat the process as alive; `degraded: true` + `db: "down"` signal that
 * something is wrong. Readiness probes should combine this with monitoring.
 */
export async function GET() {
  const uptimeSeconds = Math.round(process.uptime());
  const timestamp = new Date().toISOString();

  let dbStatus: "up" | "down" = "up";
  let degraded = false;

  try {
    await db.$queryRaw`SELECT 1`;
  } catch {
    dbStatus = "down";
    degraded = true;
  }

  return NextResponse.json({
    ok: true,
    service: "vybe",
    db: dbStatus,
    uptimeSeconds,
    timestamp,
    ...(degraded ? { degraded: true } : {}),
  });
}
