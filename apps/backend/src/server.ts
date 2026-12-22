import { createApp } from "./app";
import { createPool } from "./db";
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
