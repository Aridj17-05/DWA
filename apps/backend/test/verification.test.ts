/**
 * Licence verification with the rule on (as in production): an unverified
 * pharmacist's pharmacy is hidden from patients and takes no reservation, and
 * they can't open the prescriptions inbox, until an admin verifies them.
 */
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { createApp } from "../src/app";
import { createPool } from "../src/db";
import { pendingLicences, requireVerifiedFromEnv, reviewLicence } from "../src/auth/verification";
import { makeHandlers } from "../src/jobs/handlers";
import { JobQueue } from "../src/jobs/queue";
import { findOrCreatePatient } from "../src/patients";
import { memoryStore, testAccounts } from "./helpers";

const pool = createPool();
const accounts = testAccounts("verify");
const server = createApp(pool, { licenceStore: memoryStore(), imageStore: memoryStore(), requireVerifiedLicence: true }).listen(0, "127.0.0.1");
let base = "";
const fx = { cookie: "", email: "", pharmacyId: "", medicineId: "", medicineName: "", adminEmail: `admin-${accounts.tag}@auth-test.dwa.test` };

async function call(method: string, path: string, body?: unknown, cookie?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, setCookie: res.headers.getSetCookie() };
}

before(async () => {
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const body = accounts.signUpBody();
  fx.email = body.email;
  const signUp = await call("POST", "/auth/sign-up", body);
  assert.equal(signUp.status, 201);
  fx.cookie = signUp.setCookie.find((c) => c.startsWith("dwa_session="))!.split(";")[0];
  fx.pharmacyId = signUp.body.pharmacies[0].id;
  const med = await pool.query<{ id: string; commercial_name: string }>("SELECT id, commercial_name FROM medicines ORDER BY commercial_name LIMIT 1");
  fx.medicineId = med.rows[0].id;
  fx.medicineName = med.rows[0].commercial_name;
  await pool.query(
    `INSERT INTO pharmacy_stock (pharmacy_id, medicine_id, batch_barcode, expiry_date, total_quantity)
     VALUES ($1, $2, 'VERIFY-1', CURRENT_DATE + 200, 5)`,
    [fx.pharmacyId, fx.medicineId],
  );
  // the reviewer: an admin account of this file
  // a hash no password matches: this account can't sign in, it only reviews
  await pool.query("INSERT INTO users (email, full_name, role, password_hash) VALUES ($1, 'Test Admin', 'admin', 'no-sign-in')", [fx.adminEmail]);
});

after(async () => {
  server.closeAllConnections();
  server.close();
  // the review points at the admin (ON DELETE RESTRICT): remove it before the accounts
  await pool.query("DELETE FROM pharmacist_verifications WHERE reviewed_by IN (SELECT id FROM users WHERE email = $1)", [fx.adminEmail]);
  await accounts.cleanup(pool);
  await pool.end();
});

const reserve = () => call("POST", "/reservations", { pharmacy_id: fx.pharmacyId, medicine_id: fx.medicineId, quantity: 1, full_name: "Verify Guest", phone: "0555 00 00 31" });
const inSearch = async () => {
  const res = await call("GET", `/search?q=${encodeURIComponent(fx.medicineName)}&allow_equivalents=false&limit=100&log=false`);
  return res.body.results.some((r: { pharmacy_id: string }) => r.pharmacy_id === fx.pharmacyId);
};

describe("licence verification (rule on)", () => {
  test("the rule follows REQUIRE_VERIFIED_LICENCE, and is on by default in production", () => {
    assert.equal(requireVerifiedFromEnv({ NODE_ENV: "production" }), true);
    assert.equal(requireVerifiedFromEnv({ NODE_ENV: "development" }), false);
    assert.equal(requireVerifiedFromEnv({ NODE_ENV: "production", REQUIRE_VERIFIED_LICENCE: "false" }), false);
    assert.equal(requireVerifiedFromEnv({ REQUIRE_VERIFIED_LICENCE: "true" }), true);
  });

  test("pending: hidden from patients, no reservation, no prescriptions", async () => {
    assert.ok((await pendingLicences(pool)).some((l) => l.email === fx.email));
    assert.equal((await call("GET", `/pharmacies/${fx.pharmacyId}`)).status, 404);
    const list = await call("GET", "/pharmacies?wilaya=Alger&limit=200");
    assert.ok(!list.body.some((p: { id: string }) => p.id === fx.pharmacyId));
    assert.equal(await inSearch(), false);
    assert.equal((await reserve()).status, 404);
    const inbox = await call("GET", `/pharmacies/${fx.pharmacyId}/prescriptions`, undefined, fx.cookie);
    assert.equal(inbox.status, 403);
    // their own stock still works, so they can prepare while waiting
    assert.equal((await call("GET", `/pharmacies/${fx.pharmacyId}/stock`, undefined, fx.cookie)).status, 200);
    // ...and their settings and the shifts list on their dashboard
    assert.equal((await call("GET", `/pharmacies/${fx.pharmacyId}/shifts`)).status, 200);
    const renamed = await call("PATCH", `/pharmacies/${fx.pharmacyId}`, { address: "12 rue des Tests, Alger" }, fx.cookie);
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.address, "12 rue des Tests, Alger");
  });

  test("pending: a back-in-stock alert is not told about this pharmacy, and stays on", async () => {
    const client = await pool.connect();
    let patientId = "";
    try {
      patientId = await findOrCreatePatient(client, "+213555000032", "Verify Alert Guest");
    } finally {
      client.release();
    }
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO stock_alerts_reminders (user_id, medicine_id, alert_type, pharmacy_id) VALUES ($1, $2, 'back_in_stock', $3) RETURNING id`,
      [patientId, fx.medicineId, fx.pharmacyId],
    );
    try {
      const handlers = makeHandlers(pool, new JobQueue(pool), { send: async () => undefined }, true);
      await handlers.back_in_stock({ id: "0", type: "back_in_stock", payload: { medicine_id: fx.medicineId, pharmacy_id: fx.pharmacyId }, attempts: 1, max_attempts: 5 });
      const told = await pool.query("SELECT 1 FROM jobs WHERE type = 'notify' AND payload->>'user_id' = $1", [patientId]);
      assert.equal(told.rowCount, 0);
      const still = await pool.query<{ is_active: boolean }>("SELECT is_active FROM stock_alerts_reminders WHERE id = $1", [rows[0].id]);
      assert.equal(still.rows[0].is_active, true);
    } finally {
      await pool.query("DELETE FROM stock_alerts_reminders WHERE user_id = $1", [patientId]);
      await pool.query("DELETE FROM jobs WHERE type = 'notify' AND payload->>'user_id' = $1", [patientId]);
      await pool.query("DELETE FROM users WHERE id = $1", [patientId]);
    }
  });

  test("only an admin can review", async () => {
    await assert.rejects(reviewLicence(pool, fx.email, fx.email, { decision: "verified" }), /No admin account/);
  });

  test("verified: listed, reservable, inbox open", async () => {
    const done = await reviewLicence(pool, fx.email, fx.adminEmail, { decision: "verified" });
    assert.equal(done.status, "verified");
    assert.equal((await call("GET", `/pharmacies/${fx.pharmacyId}`)).status, 200);
    assert.equal(await inSearch(), true);
    assert.equal((await reserve()).status, 201);
    assert.equal((await call("GET", `/pharmacies/${fx.pharmacyId}/prescriptions`, undefined, fx.cookie)).status, 200);
    const me = await call("GET", "/auth/me", undefined, fx.cookie);
    assert.equal(me.body.verification.status, "verified");
  });

  test("rejected: hidden again, with the reason shown to the pharmacist", async () => {
    await reviewLicence(pool, fx.email, fx.adminEmail, { decision: "rejected", reason: "Licence number does not match the document" });
    assert.equal((await call("GET", `/pharmacies/${fx.pharmacyId}`)).status, 404);
    const me = await call("GET", "/auth/me", undefined, fx.cookie);
    assert.equal(me.body.verification.status, "rejected");
    assert.equal(me.body.verification.rejection_reason, "Licence number does not match the document");
  });
});
