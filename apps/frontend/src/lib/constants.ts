/*
 * Numbers the patient pages share. They must match the backend:
 * DEPOSIT_DZD is DEPOSIT_DZD in apps/backend/src/payments/payments.service.ts,
 * REFILL_LEAD_DAYS is REFILL_LEAD_DAYS in apps/backend/src/jobs/handlers.ts,
 * and MAX_BOXES is the 1 to 5 limit of POST /reservations.
 */

/** Deposit for a 4-hour hold, in DZD. The server fixes the amount, this is only shown. */
export const DEPOSIT_DZD = 100;
/** Most boxes one reservation can hold. */
export const MAX_BOXES = 5;
/** Refill reminders go out this many days before a treatment runs out. */
export const REFILL_LEAD_DAYS = 5;
