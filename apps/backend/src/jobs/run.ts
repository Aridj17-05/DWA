import os from "node:os";
import type { Pool } from "pg";
import { logSender, makeHandlers } from "./handlers";
import { JobQueue } from "./queue";
import { scheduleTick } from "./scheduler";
import { Worker } from "./worker";

/**
 * Starts taking jobs from the queue, plus the housekeeping every 30 s (refill
 * reminders due, jobs of a worker that died). Used by the worker process
 * (src/worker.ts) and, with RUN_WORKER_IN_API=true, inside the API process for
 * hosts with a single free service (docs/DEPLOY.md). Returns a stop function
 * that lets the current jobs finish.
 */
export function startJobs(pool: Pool, concurrency = Number(process.env.WORKER_CONCURRENCY ?? 2)): () => Promise<void> {
  const queue = new JobQueue(pool);
  const worker = new Worker({
    id: `${os.hostname()}:${process.pid}`,
    queue,
    handlers: makeHandlers(pool, queue, logSender),
    concurrency,
  });

  async function housekeeping(): Promise<void> {
    try {
      await scheduleTick(pool);
      const reaped = await queue.reapExpiredLeases();
      if (reaped > 0) console.warn(`[worker] put back ${reaped} job(s) whose worker died`);
    } catch (err) {
      console.error("[worker] housekeeping failed", err);
    }
  }

  worker.start();
  void housekeeping();
  const timer = setInterval(housekeeping, 30_000);
  console.log("[worker] started");

  return async () => {
    clearInterval(timer);
    await worker.stop();
  };
}
