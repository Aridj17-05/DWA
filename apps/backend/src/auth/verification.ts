import type { Pool, PoolClient } from "pg";
import { ApiError } from "../errors";

/*
 * Licence verification. Every sign-up creates a `pending` row in
 * pharmacist_verifications; an admin then verifies or rejects it
 * (src/scripts/licence.ts, `npm run licence`).
 *
 * While it is not verified, and when the rule is on, the account's pharmacies
 * are hidden from patients (search, map, pharmacy page), take no reservation,
 * and the pharmacist can't open the prescriptions of their wilaya (patients'
 * health data). The rule is on in production; tests and local development
 * leave it off unless REQUIRE_VERIFIED_LICENCE=true.
 *
 * Accounts with no verification row at all (the seed's demo pharmacies) count
 * as verified: every real sign-up has one.
 */
export function requireVerifiedFromEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.REQUIRE_VERIFIED_LICENCE === "true") return true;
  if (env.REQUIRE_VERIFIED_LICENCE === "false") return false;
  return env.NODE_ENV === "production";
}

/** SQL condition, true when the pharmacy `idExpr` may be shown to patients. */
export function listedPharmacySql(idExpr: string): string {
  return `NOT EXISTS (SELECT 1 FROM pharmacies lp JOIN pharmacist_verifications lv ON lv.user_id = lp.owner_id
                      WHERE lp.id = ${idExpr} AND lv.status <> 'verified')`;
}

/** 403 unless this pharmacist's licence is verified. */
export async function assertLicenceVerified(db: Pool | PoolClient, userId: string): Promise<void> {
  const { rows } = await db.query<{ status: string }>("SELECT status FROM pharmacist_verifications WHERE user_id = $1", [userId]);
  if (rows.length > 0 && rows[0].status !== "verified") {
    throw new ApiError(403, "forbidden", "Your licence has not been verified yet");
  }
}

export type LicenceDecision = { decision: "verified" } | { decision: "rejected"; reason: string };

/** An admin's decision on a pharmacist's licence, found by the pharmacist's email. */
export async function reviewLicence(pool: Pool, pharmacistEmail: string, reviewerEmail: string, d: LicenceDecision) {
  const reviewer = await pool.query<{ id: string }>("SELECT id FROM users WHERE lower(email) = lower($1) AND role = 'admin'", [reviewerEmail]);
  if (reviewer.rowCount === 0) throw new Error(`No admin account with the email ${reviewerEmail}`);
  const { rows } = await pool.query<{ license_number: string; status: string }>(
    `UPDATE pharmacist_verifications v
        SET status = $3, rejection_reason = $4, reviewed_by = $2, reviewed_at = now()
       FROM users u
      WHERE u.id = v.user_id AND lower(u.email) = lower($1)
      RETURNING v.license_number, v.status`,
    [pharmacistEmail, reviewer.rows[0].id, d.decision, d.decision === "rejected" ? d.reason : null],
  );
  if (rows.length === 0) throw new Error(`No licence for ${pharmacistEmail}`);
  return rows[0];
}

/** Licences waiting for a decision, oldest first. */
export async function pendingLicences(pool: Pool) {
  const { rows } = await pool.query<{ email: string; full_name: string; license_number: string; created_at: string }>(
    `SELECT u.email, u.full_name, v.license_number, v.created_at
       FROM pharmacist_verifications v JOIN users u ON u.id = v.user_id
      WHERE v.status = 'pending' ORDER BY v.created_at`,
  );
  return rows;
}
