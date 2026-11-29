import { Hono } from "hono";

import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import { requireJobsSecret } from "./auth";
import { isJobName, runAll, runJob } from "./runner";

/**
 * Scheduled work, called by a scheduler (GitHub Actions, Vercel cron, ...) with
 * `Authorization: Bearer $CRON_SECRET`. A failing job answers 500 so the scheduler
 * shows it; the reason is in the `job_run` table, never in the response.
 */
export const jobsRouter = new Hono()
  /* GET too: Vercel Cron can only issue GET. Still needs the bearer secret. */
  .on(["GET", "POST"], "/run-all", requireJobsSecret, async (c) => {
    const results = await runAll();
    const ok = results.every((result) => result.ok);
    return c.json({ ok, results }, ok ? 200 : 500);
  })
  .post("/run/:job", requireJobsSecret, async (c) => {
    const name = c.req.param("job");
    if (!isJobName(name)) {
      throw new HttpException(HttpStatusCode.NOT_FOUND, {
        code: "error.notFound",
      });
    }
    const result = await runJob(name);
    return c.json(result, result.ok ? 200 : 500);
  });
