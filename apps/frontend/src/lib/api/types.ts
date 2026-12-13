/*
 * Shapes the backend sends back. They follow apps/backend/src/**, with one rule:
 * JSON has no Date type, so every Date on the backend arrives here as an ISO string.
 * Field names are snake_case, like the backend.
 */

export type ISODateTime = string; // 2026-12-03T10:00:00.000Z
export type ISODate = string; // 2026-12-03

export type GeoPoint = { lat: number; lng: number };

/* ---------- stock (pharmacist) ---------- */

/** One row of a pharmacy's stock: StockBatch in apps/backend/src/stock/stock.service.ts. */
export type StockBatch = {
  id: string;
  pharmacy_id: string;
  medicine_id: string;
  batch_barcode: string;
  production_date: ISODate | null;
  expiry_date: ISODate;
  total_quantity: number;
  /** Boxes held by reservations; the total can't go below this. */
  reserved_quantity: number;
  /** total_quantity - reserved_quantity */
  available_quantity: number;
  low_stock_threshold: number;
  price_dzd: number | null;
  stock_status: StockStatus;
  /** Decided by the server (expiry_date before today). */
  is_expired: boolean;
  updated_at: ISODateTime;
  medicine_name: string;
  generic_dci_name: string;
  strength: string | null;
  dosage_form: string | null;
  barcode_ean: string | null;
};

/** A medicine of the national catalogue: CatalogueMedicine in stock.service.ts. */
export type CatalogueMedicine = {
  id: string;
  commercial_name: string;
  generic_dci_name: string;
  strength: string | null;
  dosage_form: string | null;
  barcode_ean: string | null;
  is_prescription_only: boolean;
  chifa_reimbursable: boolean;
};

/* ---------- search ---------- */

export type StockStatus = "in_stock" | "low_stock" | "out_of_stock";

export type MatchedMedicine = {
  id: string;
  commercial_name: string;
  generic_dci_name: string;
  dosage_form: string | null;
  strength: string | null;
  chifa_reimbursable: boolean;
  is_prescription_only: boolean;
  similarity_score: number;
};

export type SearchResultItem = {
  medicine_id: string;
  commercial_name: string;
  generic_dci_name: string;
  dosage_form: string | null;
  strength: string | null;
  chifa_reimbursable: boolean;
  is_prescription_only: boolean;
  is_equivalent: boolean;
  equivalent_to_medicine_id: string | null;
  pharmacy_id: string;
  pharmacy_name: string;
  wilaya: string;
  commune: string;
  address: string;
  phone: string | null;
  location: GeoPoint | null;
  distance_meters: number | null;
  total_available: number;
  min_price_dzd: number | null;
  max_price_dzd: number | null;
  nearest_expiry: ISODate | null;
  stock_status: StockStatus;
  batch_count: number;
  rating_avg: number | null;
  is_on_duty_now: boolean;
  is_pro_active: boolean;
};

export type SearchResponse = {
  query: string;
  matched_medicines: MatchedMedicine[];
  used_equivalents: boolean;
  results: SearchResultItem[];
  total_count: number;
};

/* ---------- pharmacies ---------- */

export type ShiftType = "night" | "weekend" | "holiday";

export type DutyShift = {
  id: string;
  pharmacy_id: string;
  duty_date: ISODate;
  shift_type: ShiftType;
  starts_at: ISODateTime;
  ends_at: ISODateTime;
  notes: string | null;
};

/** Opening hours as stored: { mon_fri: "08:00-20:00", sat: "closed", ... } */
export type OpeningHours = Partial<Record<"mon_fri" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", string>>;

export type PublicPharmacy = {
  id: string;
  name: string;
  wilaya: string;
  commune: string;
  address: string;
  phone: string | null;
  location: GeoPoint | null;
  opening_hours: OpeningHours;
  rating_avg: number | null;
  rating_count: number;
  is_pro_active: boolean;
  is_on_duty_now: boolean;
  /** The shift running now, or the next one coming. */
  next_shift: DutyShift | null;
  /** Only when the list was asked with lat and lng. */
  distance_m?: number;
};

export type PharmacyReview = { rating: number; comment: string; created_at: ISODateTime };

export type PharmacyRatings = {
  rating_avg: number | null;
  count: number;
  /** The 20 latest reviews that have a comment. */
  reviews: PharmacyReview[];
};

/* ---------- reservations ---------- */

export type ReservationStatus =
  | "pending_payment"
  | "confirmed_held"
  | "ready_for_pickup"
  | "completed"
  | "expired"
  | "cancelled";

export type Reservation = {
  id: string;
  patient_id: string;
  pharmacy_id: string;
  stock_id: string;
  quantity: number;
  status: ReservationStatus;
  hold_duration_hours: 2 | 4;
  hold_expires_at: ISODateTime | null;
  pickup_code: string | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

export type ReservationDetails = Reservation & {
  pharmacy_name: string;
  pharmacy_address: string;
  pharmacy_phone: string | null;
  medicine_id: string;
  medicine_name: string;
  medicine_strength: string | null;
  batch_barcode: string;
  /** Postgres NUMERIC: a string such as "350.00". */
  price_dzd: string | null;
};

export type Rating = {
  id: string;
  reservation_id: string;
  pharmacy_id: string;
  rating: number;
  comment: string | null;
  created_at: ISODateTime;
};

/* ---------- payments ---------- */

export type PaymentStatus = "pending" | "paid" | "failed" | "refunded";

export type Payment = {
  id: string;
  chargily_checkout_id: string | null;
  payment_purpose: "reservation_deposit" | "pro_plan";
  reservation_id: string | null;
  pharmacy_id: string;
  /** Postgres NUMERIC: a string such as "100.00". */
  amount_dzd: string;
  status: PaymentStatus;
  webhook_verified: boolean;
  paid_at: ISODateTime | null;
  created_at: ISODateTime;
};

export type CheckoutResult = {
  payment_id: string;
  checkout_url: string;
  /** "live" or "test" with Chargily, "demo" when the backend has no Chargily key. */
  mode: string;
};

/* ---------- alerts and reminders ---------- */

export type Alert = {
  id: string;
  user_id: string;
  medicine_id: string;
  pharmacy_id: string | null;
  alert_type: "back_in_stock" | "refill_reminder";
  refill_interval_days: number | null;
  next_trigger_at: ISODateTime | null;
  last_notified_at: ISODateTime | null;
  is_active: boolean;
  created_at: ISODateTime;
};

/* ---------- prescriptions (patient side) ---------- */

export type PrescriptionStatus = "uploaded" | "answered" | "closed";
export type Availability = "available" | "partial" | "unavailable";

export type PharmacyContact = { id: string; name: string; address: string; commune: string; phone: string | null };

export type PrescriptionResponse = {
  id: string;
  availability_status: Availability;
  response_notes: string | null;
  responded_at: ISODateTime;
  pharmacy: PharmacyContact;
  referred_pharmacy: PharmacyContact | null;
};

/** What POST /prescriptions returns. */
export type PrescriptionCreated = {
  id: string;
  wilaya: string;
  patient_notes: string | null;
  status: PrescriptionStatus;
  created_at: ISODateTime;
};

/** What GET /prescriptions/:id returns: the prescription, a link to the photo, and every answer. */
export type PrescriptionForPatient = PrescriptionCreated & {
  /** Expires after 5 minutes: fetch the prescription again for a new one. */
  image_url: string;
  responses: PrescriptionResponse[];
};

/* ---------- accounts (pharmacists) ---------- */

export type OwnedPharmacy = {
  id: string;
  owner_id: string;
  name: string;
  wilaya: string;
  commune: string;
  address: string;
  phone: string | null;
  location: GeoPoint | null;
  opening_hours: OpeningHours;
  pro_plan_until: ISODateTime | null;
  rating_avg: number | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

export type Session = {
  user: {
    id: string;
    email: string;
    role: "pharmacist" | "admin";
    full_name: string;
    phone: string | null;
    law_18_07_consent_at: ISODateTime | null;
    created_at: ISODateTime;
  };
  pharmacies: OwnedPharmacy[];
  /** The licence check. null if the account has none. */
  verification: {
    license_number: string;
    status: "pending" | "verified" | "rejected";
    rejection_reason: string | null;
    created_at: ISODateTime;
    reviewed_at: ISODateTime | null;
  } | null;
};
