import type { Pool } from "pg";
import { withTransaction } from "../db";
import { ApiError } from "../errors";
import { assertOwnsPharmacy, type SessionUser } from "../auth/session";
import { findOrCreatePatient } from "../patients";
import { listedPharmacySql } from "../auth/verification";

export type ReservationStatus =
  | "pending_payment"
  | "confirmed_held"
  | "ready_for_pickup"
  | "completed"
  | "expired"
  | "cancelled";

export const ACTIVE_STATUSES: ReservationStatus[] = ["pending_payment", "confirmed_held", "ready_for_pickup"];

export interface Reservation {
  id: string;
  patient_id: string;
  pharmacy_id: string;
  stock_id: string;
  quantity: number;
  status: ReservationStatus;
  hold_duration_hours: 2 | 4;
  hold_expires_at: Date | null;
  pickup_code: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface ReservationDetails extends Reservation {
  pharmacy_name: string;
  pharmacy_address: string;
  pharmacy_phone: string | null;
  medicine_id: string;
  medicine_name: string;
  medicine_strength: string | null;
  batch_barcode: string;
  price_dzd: string | null;
}

export interface CreateReservationInput {
  pharmacyId: string;
  medicineId: string;
  quantity: number;
  fullName: string;
  phone: string; // already normalized to +213XXXXXXXXX
  withDeposit: boolean;
}

const DETAILS_SELECT = `
  SELECT r.*,
         p.name           AS pharmacy_name,
         p.address        AS pharmacy_address,
         p.phone          AS pharmacy_phone,
         m.id             AS medicine_id,
         m.commercial_name AS medicine_name,
         m.strength       AS medicine_strength,
         s.batch_barcode,
         s.price_dzd
  FROM reservations r
  JOIN pharmacies p     ON p.id = r.pharmacy_id
  JOIN pharmacy_stock s ON s.id = r.stock_id
  JOIN medicines m      ON m.id = s.medicine_id`;

export class ReservationService {
  /** requireVerified: refuse reservations at a pharmacy whose owner's licence isn't verified. */
  constructor(
    private readonly pool: Pool,
    private readonly requireVerified = false,
  ) {}

  /**
   * Patients don't have accounts: they reserve with a name and a phone number,
   * and the phone is what links their reservations together.
   *
   * The batch is chosen here (soonest expiry first), but the actual hold is
   * fn_create_reservation, which locks the stock row and re-checks the quantity.
   * If someone else takes the boxes in between, it raises and we return 409.
   */
  async create(input: CreateReservationInput): Promise<Reservation> {
    return withTransaction(this.pool, async (client) => {
      if (this.requireVerified) {
        // the same answer as an unknown pharmacy: patients never see unverified ones
        const listed = await client.query(`SELECT 1 FROM pharmacies p WHERE p.id = $1 AND ${listedPharmacySql("p.id")}`, [input.pharmacyId]);
        if (listed.rowCount === 0) throw new ApiError(404, "not_found", `Pharmacy ${input.pharmacyId} not found`);
      }
      const patientId = await findOrCreatePatient(client, input.phone, input.fullName);

      const batch = await client.query<{ id: string }>(
        `SELECT id
         FROM pharmacy_stock
         WHERE pharmacy_id = $1
           AND medicine_id = $2
           AND expiry_date >= CURRENT_DATE
           AND total_quantity - reserved_quantity >= $3
         ORDER BY expiry_date
         LIMIT 1`,
        [input.pharmacyId, input.medicineId, input.quantity],
      );
      if (batch.rowCount === 0) {
        throw new ApiError(409, "insufficient_stock", "No batch has enough boxes for this reservation");
      }

      const holdHours = input.withDeposit ? 4 : 2;
      const created = await client.query<{ id: string }>(
        "SELECT fn_create_reservation($1, $2, $3, $4, $5::smallint) AS id",
        [patientId, batch.rows[0].id, input.pharmacyId, input.quantity, holdHours],
      );

      const row = await client.query<Reservation>("SELECT * FROM reservations WHERE id = $1", [created.rows[0].id]);
      return row.rows[0];
    });
  }

  async get(id: string): Promise<ReservationDetails> {
    const { rows } = await this.pool.query<ReservationDetails>(`${DETAILS_SELECT} WHERE r.id = $1`, [id]);
    if (rows.length === 0) throw new ApiError(404, "not_found", `Reservation ${id} not found`);
    return rows[0];
  }

  /** The pharmacy's inbox, oldest first so the earliest holds are handled first. */
  async listForPharmacy(user: SessionUser, pharmacyId: string, statuses: ReservationStatus[]): Promise<ReservationDetails[]> {
    await assertOwnsPharmacy(this.pool, user, pharmacyId);
    const { rows } = await this.pool.query<ReservationDetails>(
      `${DETAILS_SELECT}
       WHERE r.pharmacy_id = $1 AND r.status = ANY($2::reservation_status[])
       ORDER BY r.created_at`,
      [pharmacyId, statuses],
    );
    return rows;
  }

  /**
   * Moves a reservation forward without touching stock (confirming it, or
   * marking it ready). trg_reservation_state_machine rejects illegal moves.
   */
  async advance(user: SessionUser, id: string, to: "confirmed_held" | "ready_for_pickup"): Promise<Reservation> {
    await this.assertPharmacistOf(user, id);
    const { rows } = await this.pool.query<Reservation>(
      "UPDATE reservations SET status = $2 WHERE id = $1 RETURNING *",
      [id, to],
    );
    if (rows.length === 0) throw new ApiError(404, "not_found", `Reservation ${id} not found`);
    return rows[0];
  }

  /**
   * Ends a reservation. fn_close_reservation updates the stock in the same
   * transaction: 'completed' removes the boxes from total_quantity,
   * 'cancelled' gives them back.
   */
  async close(user: SessionUser, id: string, to: "completed" | "cancelled"): Promise<Reservation> {
    await this.assertPharmacistOf(user, id);
    return this.finish(id, to);
  }

  /** The patient cancels their own reservation. A wrong phone looks like a wrong id. */
  async cancelByPatient(id: string, phone: string): Promise<Reservation> {
    const { rows } = await this.pool.query<{ phone: string | null }>(
      "SELECT u.phone FROM reservations r JOIN users u ON u.id = r.patient_id WHERE r.id = $1",
      [id],
    );
    if (!rows[0] || rows[0].phone !== phone) throw new ApiError(404, "not_found", `Reservation ${id} not found`);
    return this.finish(id, "cancelled");
  }

  private async assertPharmacistOf(user: SessionUser, id: string): Promise<void> {
    const { rows } = await this.pool.query<{ pharmacy_id: string }>("SELECT pharmacy_id FROM reservations WHERE id = $1", [id]);
    if (rows.length === 0) throw new ApiError(404, "not_found", `Reservation ${id} not found`);
    await assertOwnsPharmacy(this.pool, user, rows[0].pharmacy_id);
  }

  private async finish(id: string, to: "completed" | "cancelled"): Promise<Reservation> {
    return withTransaction(this.pool, async (client) => {
      await client.query("SELECT fn_close_reservation($1, $2::reservation_status)", [id, to]);
      const { rows } = await client.query<Reservation>("SELECT * FROM reservations WHERE id = $1", [id]);
      return rows[0];
    });
  }
}
