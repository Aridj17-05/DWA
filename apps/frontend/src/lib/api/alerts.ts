import { apiDelete, apiGet, apiPatch, apiPost } from "./client";
import type { Alert } from "./types";

type Person = {
  /** An Algerian mobile. */
  phone: string;
  full_name?: string;
};

/**
 * POST /alerts, back in stock. Returns the alert (201 when new, 200 when the same alert already existed).
 * Error already_in_stock (409) means the medicine can be reserved right now.
 */
export function createBackInStockAlert(input: Person & { medicine_id: string; pharmacy_id?: string }) {
  return apiPost<Alert>("/alerts", { type: "back_in_stock", ...input });
}

/** POST /alerts, refill reminder. refill_interval_days is 1 to 365, days_left is 0 to 365. */
export function createRefillReminder(
  input: Person & { medicine_id: string; refill_interval_days: number; days_left: number },
) {
  return apiPost<Alert>("/alerts", { type: "refill_reminder", ...input });
}

/** GET /alerts/:id. The phone must match, or the answer is not_found. */
export function getAlert(id: string, phone: string, signal?: AbortSignal) {
  return apiGet<Alert>(`/alerts/${id}`, { phone }, signal);
}

/** PATCH /alerts/:id. The patient bought a new box: the next reminder moves one cycle later. */
export function markRefilled(id: string, phone: string) {
  return apiPatch<Alert>(`/alerts/${id}`, { phone, refilled: true });
}

/** DELETE /alerts/:id. Stops the alert. Stopping twice is fine. */
export function stopAlert(id: string, phone: string) {
  return apiDelete<Alert>(`/alerts/${id}`, { phone });
}
