import { apiGet, apiPatch } from "./client";
import type { DutyShift, GeoPoint, OpeningHours, PharmacyRatings, PublicPharmacy } from "./types";

export type PharmacyListParams = {
  wilaya?: string;
  commune?: string;
  /** Only the pharmacies on duty right now. */
  on_duty?: boolean;
  /** Send lat and lng together to get the closest first, with distance_m on each row. */
  lat?: number;
  lng?: number;
  /** 1 to 200, default 100. */
  limit?: number;
};

/** GET /pharmacies. Public. For the map and the "de garde" list. */
export function listPharmacies(params: PharmacyListParams = {}, signal?: AbortSignal) {
  return apiGet<PublicPharmacy[]>("/pharmacies", params, signal);
}

/** GET /pharmacies/:id. Public. Includes rating_count, is_on_duty_now and next_shift. */
export function getPharmacy(id: string, signal?: AbortSignal) {
  return apiGet<PublicPharmacy>(`/pharmacies/${id}`, undefined, signal);
}

/** GET /pharmacies/:id/shifts. Public. Shifts that are not over yet, soonest first. */
export function getPharmacyShifts(id: string, signal?: AbortSignal) {
  return apiGet<DutyShift[]>(`/pharmacies/${id}/shifts`, undefined, signal);
}

/** GET /pharmacies/:id/ratings. Public. The average, the count and the latest reviews. */
export function getPharmacyRatings(id: string, signal?: AbortSignal) {
  return apiGet<PharmacyRatings>(`/pharmacies/${id}/ratings`, undefined, signal);
}

export type PharmacyChanges = {
  name?: string;
  address?: string;
  phone?: string | null;
  /** null removes the map pin. */
  location?: GeoPoint | null;
  /** Each value "HH:MM-HH:MM" or "closed". */
  opening_hours?: OpeningHours;
};

/** PATCH /pharmacies/:id. The owner only. Only the fields sent change; wilaya and commune can't. */
export function updatePharmacy(id: string, changes: PharmacyChanges) {
  return apiPatch<PublicPharmacy>(`/pharmacies/${id}`, changes);
}
