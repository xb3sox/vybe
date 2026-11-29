/**
 * Job registry + runner. Every job is bounded (a fixed batch), idempotent and safe to
 * run from two workers at once; `runJob` records one `job_run` row per run so an admin
 * can see what ran, when, how much it did and how it failed.
 */
import { eq } from "@workspace/db";
import { jobRun } from "@workspace/db/schema";
import { db } from "@workspace/db/server";
import { logger } from "@workspace/shared/logger";

import { retryCancelledSlots } from "../bookings/cancel";
import { completeDueBookings } from "../bookings/complete";
import { expireHolds } from "../bookings/holds";
import { resolvePendingRefunds } from "../bookings/refunds";
import { expirePendingUploads } from "../uploads/service";
import { sendOutbox } from "./outbox";
import { enqueueReminders, enqueueReviewRequests } from "./reminders";

export const JOBS = {
  "expire-holds": async () => ({ ...(await expireHolds()) }),
  "complete-bookings": async () => ({ ...(await completeDueBookings()) }),
  sweep: async () => ({
    refunds: await resolvePendingRefunds(),
    cancelledSlots: (await retryCancelledSlots()).length,
  }),
  reminders: () => enqueueReminders(),
  "review-requests": () => enqueueReviewRequests(),
  uploads: () => expirePendingUploads(),
  /** Last: it sends what the jobs above just queued. */
  "send-outbox": () => sendOutbox(),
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
    const counts = await JOBS[name]();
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
