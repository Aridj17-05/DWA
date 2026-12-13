import { apiDelete, apiPost } from "./client";
import type { DutyShift, ISODate, ISODateTime, ShiftType } from "./types";

/*
 * The pharmacist's on-duty rota (apps/backend/src/pharmacies/pharmacies.routes.ts).
 * Reading it is public: getPharmacyShifts in pharmacies.ts. Changing it needs
 * the signed-in owner (401 signed out, 403 someone else's, 404 unknown).
 */

export type NewShiftInput = {
  duty_date: ISODate;
  shift_type: ShiftType;
  /** With a time zone, for example 2026-12-20T20:00:00+01:00. */
  starts_at: ISODateTime;
  /** After starts_at, and not already over (else 400 validation_failed). */
  ends_at: ISODateTime;
  /** 300 characters at most. */
  notes?: string | null;
};

/** POST /pharmacies/:id/shifts (201). One shift of each type per day, else 409 unique_violation. */
export function addShift(pharmacyId: string, shift: NewShiftInput) {
  return apiPost<DutyShift>(`/pharmacies/${encodeURIComponent(pharmacyId)}/shifts`, shift);
}

/** DELETE /shifts/:id. Answers with the removed shift. */
export function removeShift(shiftId: string) {
  return apiDelete<DutyShift>(`/shifts/${encodeURIComponent(shiftId)}`);
}
