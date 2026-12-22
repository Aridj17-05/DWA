import type { Pool } from "pg";
import { ApiError } from "../errors";
import { assertOwnsPharmacy, type SessionUser } from "../auth/session";
import { listedPharmacySql } from "../auth/verification";

export type ShiftType = "night" | "weekend" | "holiday";

export interface DutyShift {
  id: string;
  pharmacy_id: string;
  duty_date: string; // YYYY-MM-DD
  shift_type: ShiftType;
  starts_at: Date;
  ends_at: Date;
  notes: string | null;
}

/** What patients see: the pharmacies table plus a few things worked out from it. */
export interface PublicPharmacy {
  id: string;
  name: string;
  wilaya: string;
  commune: string;
  address: string;
  phone: string | null;
  location: { lat: number; lng: number } | null;
  opening_hours: Record<string, string>;
  rating_avg: number | null;
  rating_count: number;
  is_pro_active: boolean;
  is_on_duty_now: boolean;
  next_shift: DutyShift | null; // the one running now, or the next one coming
  distance_m?: number; // only when the list is sorted by distance
}

export interface PharmacyFilter {
  wilaya?: string;
  commune?: string;
  onDutyOnly: boolean;
  near?: { lat: number; lng: number };
  limit: number;
}

export interface PharmacyChanges {
  name?: string;
  address?: string;
  phone?: string | null;
  location?: { lat: number; lng: number } | null;
  opening_hours?: Record<string, string>;
}

export interface NewShift {
  duty_date: string;
  shift_type: ShiftType;
  starts_at: string;
  ends_at: string;
  notes: string | null;
}

const SHIFT_COLUMNS = `id, pharmacy_id, to_char(duty_date, 'YYYY-MM-DD') AS duty_date, shift_type, starts_at, ends_at, notes`;

// Same rules as v_pharmacy_directory, plus the rating count and the next shift
// so the pharmacy page doesn't need a second call.
const PUBLIC_COLUMNS = `
  p.id, p.name, p.wilaya, p.commune, p.address, p.phone,
  CASE WHEN p.location IS NULL THEN NULL
       ELSE json_build_object('lat', ST_Y(p.location::geometry), 'lng', ST_X(p.location::geometry))
  END AS location,
  p.opening_hours,
  p.rating_avg::float8 AS rating_avg,
  (SELECT count(*)::int FROM pharmacy_ratings r WHERE r.pharmacy_id = p.id) AS rating_count,
  COALESCE(p.pro_plan_until > now(), false) AS is_pro_active,
  EXISTS (SELECT 1 FROM pharmacy_on_duty_rotas d
          WHERE d.pharmacy_id = p.id AND now() BETWEEN d.starts_at AND d.ends_at) AS is_on_duty_now,
  (SELECT row_to_json(s) FROM (
     SELECT ${SHIFT_COLUMNS} FROM pharmacy_on_duty_rotas d
     WHERE d.pharmacy_id = p.id AND d.ends_at > now()
     ORDER BY d.starts_at LIMIT 1) s) AS next_shift`;

export class PharmacyService {
  /** requireVerified: hide pharmacies whose owner's licence isn't verified (src/auth/verification.ts). */
  constructor(
    private readonly pool: Pool,
    private readonly requireVerified = false,
  ) {}

  /** For the map and the "on duty tonight" list. Closest first when a point is given, else by name. */
  async list(filter: PharmacyFilter): Promise<PublicPharmacy[]> {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    if (this.requireVerified) where.push(listedPharmacySql("p.id"));
    if (filter.wilaya) where.push(`lower(p.wilaya) = lower(${add(filter.wilaya)})`);
    if (filter.commune) where.push(`lower(p.commune) = lower(${add(filter.commune)})`);
    if (filter.onDutyOnly) {
      where.push(`EXISTS (SELECT 1 FROM pharmacy_on_duty_rotas d
                          WHERE d.pharmacy_id = p.id AND now() BETWEEN d.starts_at AND d.ends_at)`);
    }

    let distance = "";
    let order = "p.name";
    if (filter.near) {
      const point = `ST_SetSRID(ST_MakePoint(${add(filter.near.lng)}, ${add(filter.near.lat)}), 4326)::geography`;
      distance = `, round(ST_Distance(p.location, ${point}))::int AS distance_m`;
      where.push("p.location IS NOT NULL");
      order = "distance_m";
    }

    const { rows } = await this.pool.query<PublicPharmacy>(
      `SELECT ${PUBLIC_COLUMNS}${distance}
       FROM pharmacies p
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY ${order}
       LIMIT ${add(filter.limit)}`,
      params,
    );
    return rows;
  }

  /** unlisted: also find a pharmacy hidden because its licence isn't verified (its owner's own views). */
  async get(id: string, { unlisted = false } = {}): Promise<PublicPharmacy> {
    const listed = this.requireVerified && !unlisted ? ` AND ${listedPharmacySql("p.id")}` : "";
    const { rows } = await this.pool.query<PublicPharmacy>(`SELECT ${PUBLIC_COLUMNS} FROM pharmacies p WHERE p.id = $1${listed}`, [id]);
    if (rows.length === 0) throw new ApiError(404, "not_found", `Pharmacy ${id} not found`);
    return rows[0];
  }

  /** The owner edits their pharmacy's details. Only the fields sent are changed. */
  async update(user: SessionUser, id: string, changes: PharmacyChanges): Promise<PublicPharmacy> {
    await assertOwnsPharmacy(this.pool, user, id);

    const sets: string[] = [];
    const params: unknown[] = [id];
    const set = (column: string, value: unknown, cast = "") => {
      params.push(value);
      sets.push(`${column} = $${params.length}${cast}`);
    };

    if (changes.name !== undefined) set("name", changes.name);
    if (changes.address !== undefined) set("address", changes.address);
    if (changes.phone !== undefined) set("phone", changes.phone);
    if (changes.opening_hours !== undefined) set("opening_hours", JSON.stringify(changes.opening_hours), "::jsonb");
    if (changes.location === null) sets.push("location = NULL");
    if (changes.location) {
      params.push(changes.location.lng, changes.location.lat);
      sets.push(`location = ST_SetSRID(ST_MakePoint($${params.length - 1}, $${params.length}), 4326)::geography`);
    }

    if (sets.length > 0) {
      await this.pool.query(`UPDATE pharmacies SET ${sets.join(", ")}, updated_at = now() WHERE id = $1`, params);
    }
    return this.get(id, { unlisted: true });
  }

  /** Shifts that haven't ended yet, soonest first. Patients can see these too. */
  async shifts(pharmacyId: string): Promise<DutyShift[]> {
    // 404 for an unknown pharmacy instead of an empty list. A pending pharmacy's
    // own dashboard lists its shifts too, and shift times reveal nothing private.
    await this.get(pharmacyId, { unlisted: true });
    const { rows } = await this.pool.query<DutyShift>(
      `SELECT ${SHIFT_COLUMNS} FROM pharmacy_on_duty_rotas
       WHERE pharmacy_id = $1 AND ends_at > now()
       ORDER BY starts_at`,
      [pharmacyId],
    );
    return rows;
  }

  async addShift(user: SessionUser, pharmacyId: string, shift: NewShift): Promise<DutyShift> {
    await assertOwnsPharmacy(this.pool, user, pharmacyId);
    try {
      const { rows } = await this.pool.query<DutyShift>(
        `INSERT INTO pharmacy_on_duty_rotas (pharmacy_id, duty_date, shift_type, starts_at, ends_at, notes)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING ${SHIFT_COLUMNS}`,
        [pharmacyId, shift.duty_date, shift.shift_type, shift.starts_at, shift.ends_at, shift.notes],
      );
      return rows[0];
    } catch (err) {
      // unique_duty: one shift of each type per day
      if ((err as { code?: string }).code === "23505") {
        throw new ApiError(409, "unique_violation", `There is already a ${shift.shift_type} shift on ${shift.duty_date}`);
      }
      throw err;
    }
  }

  async removeShift(user: SessionUser, shiftId: string): Promise<DutyShift> {
    const { rows } = await this.pool.query<{ pharmacy_id: string }>("SELECT pharmacy_id FROM pharmacy_on_duty_rotas WHERE id = $1", [shiftId]);
    if (rows.length === 0) throw new ApiError(404, "not_found", `Shift ${shiftId} not found`);
    await assertOwnsPharmacy(this.pool, user, rows[0].pharmacy_id);

    const removed = await this.pool.query<DutyShift>(`DELETE FROM pharmacy_on_duty_rotas WHERE id = $1 RETURNING ${SHIFT_COLUMNS}`, [shiftId]);
    return removed.rows[0];
  }
}
