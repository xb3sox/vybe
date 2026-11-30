/**
 * Job registry + runner. Every job is bounded (a fixed batch), idempotent and safe to
 * run from two workers at once; `runJob` records one `job_run` row per run so an admin
 * can see what ran, when, how much it did and how it failed.
 */
import { eq } from "@workspace/db";
import { jobRun } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { logger } from "@workspace/shared/logger";

import { purgeRateLimits } from "../../lib/rate-limit";
import { retryCancelledSlots } from "../bookings/cancel";
import { completeDueBookings } from "../bookings/complete";
import { expireHolds, reconcileExpiredCharges } from "../bookings/holds";
import { resolvePendingRefunds } from "../bookings/refunds";
import { reconcileHostListings } from "../moderation/host-listings-reconcile";
import { expirePendingUploads } from "../uploads/service";
import { sendOutbox } from "./outbox";
import { enqueueReminders, enqueueReviewRequests } from "./reminders";

/** Total time one job may take inside `run-all`; the sweep stops cooperatively before it. */
export const JOB_TIMEOUT_MS = 90_000;
const SWEEP_BUDGET_MS = 45_000;
const SWEEP_MAX_BOOKINGS = 40;
const RECONCILE_BUDGET_MS = 30_000;

export const JOBS = {
  /** First: queued mail must never wait behind slow sweeps. */
  "send-outbox": () => sendOutbox({ deadline: Date.now() + 60_000 }),
  "expire-holds": async () => ({
    ...(await expireHolds()),
    /* Charges expired while the provider was unreachable: a late capture is refunded. */
    reconciled: await reconcileExpiredCharges({
      deadline: Date.now() + RECONCILE_BUDGET_MS,
    }),
  }),
  "complete-bookings": async () => ({ ...(await completeDueBookings()) }),
  reminders: () => enqueueReminders(),
  "review-requests": () => enqueueReviewRequests(),
  sweep: async () => {
    const deadline = Date.now() + SWEEP_BUDGET_MS;
    return {
      refunds: await resolvePendingRefunds({ deadline }),
      cancelledSlots: (
        await retryCancelledSlots(50, {
          maxBookings: SWEEP_MAX_BOOKINGS,
          deadline,
        })
      ).length,
      /* Listings out of step with their host's suspension or role (see the auth hook). */
      hostListings: await reconcileHostListings(),
    };
  },
  uploads: () => expirePendingUploads(),
  /** Drops rate-limit windows idle for two days (security hardening). */
  "rate-limits": () => purgeRateLimits(),
} as const;

export type JobName = keyof typeof JOBS;

export const JOB_NAMES = Object.keys(JOBS) as JobName[];

export const isJobName = (value: string): value is JobName =>
  Object.hasOwn(JOBS, value);

export interface JobResult {
  name: JobName;
  ok: boolean;
  counts: unknown;
}

const messageOf = (error: unknown) =>
  (error instanceof Error ? error.message : String(error))
    .split("\n")[0]
    ?.slice(0, 300) ?? "error";

export const runJob = async (name: JobName): Promise<JobResult> => {
  const [started] = await db
    .insert(jobRun)
    .values({ name })
    .returning({ id: jobRun.id });

  try {
    let timer: NodeJS.Timeout | undefined;
    const counts = await Promise.race([
      JOBS[name](),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("job timed out")),
          JOB_TIMEOUT_MS,
        );
        timer.unref();
      }),
    ]).finally(() => clearTimeout(timer));
    if (started) {
      await db
        .update(jobRun)
        .set({ finishedAt: new Date(), counts: counts as never })
        .where(eq(jobRun.id, started.id));
    }
    return { name, ok: true, counts };
  } catch (error) {
    logger.error(error, `job ${name} failed`);
    if (started) {
      await db
        .update(jobRun)
        .set({ finishedAt: new Date(), error: messageOf(error) })
        .where(eq(jobRun.id, started.id))
        .catch(() => {});
    }
    return { name, ok: false, counts: null };
  }
};

/** Every job in order. One failing job never stops the rest. */
export const runAll = async () => {
  const results: JobResult[] = [];
  for (const name of JOB_NAMES) results.push(await runJob(name));
  return results;
};
