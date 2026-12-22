// The background worker, a separate process from the API: `npm run worker`.
// Run as many as you like; they share the jobs table safely. On a host with a
// single free service, set RUN_WORKER_IN_API=true on the API instead (server.ts).
import { createPool } from "./db";
import { startJobs } from "./jobs/run";

const pool = createPool();
// a dropped idle connection would otherwise crash the whole process
pool.on("error", (err) => console.error("[db] idle connection lost:", err.message));

const stopJobs = startJobs(pool);

async function shutdown(signal: string): Promise<void> {
  console.log(`[worker] ${signal}: finishing the current jobs...`);
  await stopJobs();
  await pool.end();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
