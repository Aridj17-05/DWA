import { createApp } from "./app";
import { createPool } from "./db";
import { startJobs } from "./jobs/run";
import { startExpirySweep } from "./reservations/expiry";

const port = Number(process.env.PORT ?? 4000);
const pool = createPool();
// A pooled connection the database drops while idle (Supabase's pooler does) would
// otherwise crash the API; the pool replaces it on the next query.
pool.on("error", (err) => console.error("[db] idle connection lost:", err.message));

createApp(pool).listen(port, () => {
  console.log(`DWA API listening on http://localhost:${port}`);
});

startExpirySweep(pool);

// Free hosting plans give one service: the job worker can run inside the API.
if (process.env.RUN_WORKER_IN_API === "true") startJobs(pool);
