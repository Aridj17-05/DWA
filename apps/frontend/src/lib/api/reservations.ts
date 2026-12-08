import { apiGet, apiPost } from "./client";
import type { Rating, Reservation, ReservationDetails } from "./types";

export type CreateReservationInput = {
  pharmacy_id: string;
  medicine_id: string;
  /** 1 to 5 boxes. */
  quantity: number;
  full_name: string;
  /** An Algerian mobile, any usual format: 0555123456 or +213555123456. */
  phone: string;
  /** true gives a 4-hour hold and starts in pending_payment until the 100 DZD deposit is paid. */
  with_deposit: boolean;
};

/**
 * POST /reservations. The backend picks the batch.
 * Errors to show to the patient: insufficient_stock and expired_batch (409).
 */
export function createReservation(input: CreateReservationInput) {
  return apiPost<Reservation>("/reservations", input);
}

/** GET /reservations/:id. Whoever has the id can read it, so keep the id in guest history. */
export function getReservation(id: string, signal?: AbortSignal) {
  return apiGet<ReservationDetails>(`/reservations/${id}`, undefined, signal);
}

/** POST /reservations/:id/cancel. The patient cancels their own reservation. A wrong phone gives not_found. */
export function cancelReservation(id: string, phone: string) {
  return apiPost<Reservation>(`/reservations/${id}/cancel`, { phone });
}

/** POST /reservations/:id/rating. Only after pickup (completed). A second try gives already_rated. */
export function rateReservation(id: string, input: { phone: string; rating: number; comment?: string }) {
  return apiPost<Rating>(`/reservations/${id}/rating`, input);
}

/** GET /reservations/:id/rating. The rating this patient already gave, or not_found. */
export function getReservationRating(id: string, phone: string, signal?: AbortSignal) {
  return apiGet<Rating>(`/reservations/${id}/rating`, { phone }, signal);
}
