import { apiGet, apiPost } from "./client";
import type { CheckoutResult, Payment } from "./types";

/**
 * POST /payments/checkout. Starts the 100 DZD deposit.
 * Send the person to checkout_url. A second call reuses the same pending payment.
 * Errors: not_payable (no deposit, hold over, not pending), already_paid, payment_provider_error.
 */
export function startCheckout(reservationId: string, phone: string) {
  return apiPost<CheckoutResult>("/payments/checkout", { reservation_id: reservationId, phone });
}

/**
 * GET /payments/:id. The reservation page polls this until status is "paid".
 * Only the server's webhook marks a deposit as paid: coming back from Chargily proves nothing.
 */
export function getPayment(id: string, signal?: AbortSignal) {
  return apiGet<Payment>(`/payments/${id}`, undefined, signal);
}

/** POST /payments/:id/demo-settle. Only works when the backend has no Chargily key (demo mode). */
export function settleDemoPayment(id: string, outcome: "paid" | "failed") {
  return apiPost<{ outcome: string }>(`/payments/${id}/demo-settle`, { outcome });
}
