import { API_URL, apiGet, apiPatch, apiPost } from "./client";
import type { Availability, ISODateTime, PrescriptionStatus, Reservation, ReservationDetails } from "./types";

/*
 * The pharmacist's side of reservations (apps/backend/src/reservations/
 * reservations.routes.ts). Every call needs the session cookie; the server
 * checks the pharmacy is the signed-in pharmacist's (401 signed out, 403
 * someone else's, 404 unknown).
 *
 * The database allows only these moves (fn_guard_reservation_transitions):
 *   pending_payment  -> confirmed_held | cancelled
 *   confirmed_held   -> ready_for_pickup | cancelled
 *   ready_for_pickup -> completed | cancelled
 * Anything else, for example a hold that expired meanwhile, is 409 illegal_transition.
 */

/**
 * GET /pharmacies/:id/reservations: the open ones (pending_payment,
 * confirmed_held, ready_for_pickup), oldest first. The list has no guest name
 * or phone: the pickup code is what identifies a reservation at the counter.
 */
export function listPharmacyReservations(pharmacyId: string, signal?: AbortSignal) {
  return apiGet<ReservationDetails[]>(`/pharmacies/${encodeURIComponent(pharmacyId)}/reservations`, undefined, signal);
}

/** PATCH /reservations/:id: confirm it, or mark it ready. Stock doesn't change. */
export function advanceReservation(id: string, status: "confirmed_held" | "ready_for_pickup") {
  return apiPatch<Reservation>(`/reservations/${encodeURIComponent(id)}`, { status });
}

/**
 * POST /reservations/:id/close. "completed" (collected) takes the boxes off
 * the batch; "cancelled" (declined) puts them back on the shelf.
 */
export function closeReservation(id: string, status: "completed" | "cancelled") {
  return apiPost<Reservation>(`/reservations/${encodeURIComponent(id)}/close`, { status });
}

/* ---------- prescriptions (apps/backend/src/prescriptions) ---------- */

/** One prescription in the pharmacist's inbox (PrescriptionService.inbox). No patient phone: it stays private. */
export type InboxPrescription = {
  id: string;
  wilaya: string;
  patient_notes: string | null;
  status: PrescriptionStatus;
  created_at: ISODateTime;
  /** This pharmacy already answered (one answer per pharmacy). */
  answered_by_us: boolean;
  /** Answers from every pharmacy, this one included. */
  responses_count: number;
  /** The photo. A signed link that stops working after 5 minutes: read the inbox again for a new one. */
  image_url: string;
};

/** The answer as stored (prescription_responses). */
export type PrescriptionAnswer = {
  id: string;
  prescription_id: string;
  pharmacy_id: string;
  pharmacist_id: string;
  availability_status: Availability;
  response_notes: string | null;
  referred_pharmacy_id: string | null;
  responded_at: ISODateTime;
};

export type AnswerPrescriptionInput = {
  pharmacy_id: string;
  availability_status: Availability;
  /** 500 characters at most. */
  response_notes?: string;
  /** Another pharmacy to send the patient to. Not with "available", and not this pharmacy (400 validation_failed). */
  referred_pharmacy_id?: string | null;
};

/**
 * GET /pharmacies/:id/prescriptions: prescriptions sent to this pharmacy's
 * wilaya in the last 7 days that the patient hasn't closed, newest first.
 * The local file store gives a path ("/files/..."): it is made a full link to the API.
 */
export async function listPharmacyPrescriptions(pharmacyId: string, signal?: AbortSignal) {
  const items = await apiGet<InboxPrescription[]>(`/pharmacies/${encodeURIComponent(pharmacyId)}/prescriptions`, undefined, signal);
  // Supabase gives a full link already; the local store a path on the API.
  return items.map((rx) => (rx.image_url.startsWith("/") ? { ...rx, image_url: API_URL + rx.image_url } : rx));
}

/**
 * POST /prescriptions/:id/responses (201). Errors: 409 already_answered (this
 * pharmacy answered before), 409 illegal_transition (the patient closed it),
 * 403 forbidden (another wilaya), 404 not_found (the referred pharmacy is gone).
 */
export function answerPrescription(id: string, input: AnswerPrescriptionInput) {
  return apiPost<PrescriptionAnswer>(`/prescriptions/${encodeURIComponent(id)}/responses`, input);
}
