/*
 * Admin tool for pharmacist licences, against the database in DATABASE_URL:
 *
 *   npm run licence -- list
 *   npm run licence -- verify <pharmacist email> --by <admin email>
 *   npm run licence -- reject <pharmacist email> "<reason>" --by <admin email>
 *
 * Check the licence document first (it is in the LICENCES_BUCKET bucket, or
 * apps/backend/.uploads/ without Supabase). See src/auth/verification.ts.
 */
import { createPool } from "../db";
import { pendingLicences, reviewLicence } from "../auth/verification";

async function main(args: string[]) {
  const by = args.indexOf("--by");
  const admin = by >= 0 ? args[by + 1] : undefined;
  const [command, email, reason] = by >= 0 ? args.slice(0, by) : args;
  const pool = createPool();
  try {
    if (command === "list") {
      const rows = await pendingLicences(pool);
      if (rows.length === 0) console.log("No licence is waiting.");
      for (const r of rows) console.log(`${r.created_at}  ${r.email}  ${r.full_name}  licence ${r.license_number}`);
    } else if ((command === "verify" || command === "reject") && email && admin) {
      if (command === "reject" && !reason) throw new Error("A rejection needs a reason");
      const done = await reviewLicence(pool, email, admin, command === "verify" ? { decision: "verified" } : { decision: "rejected", reason: reason! });
      console.log(`Licence ${done.license_number} of ${email}: ${done.status}`);
    } else {
      console.log('Usage: npm run licence -- list | verify <email> --by <admin email> | reject <email> "<reason>" --by <admin email>');
      process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

main(process.argv.slice(2)).catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
