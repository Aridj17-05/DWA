
export type ApiErrorCode =
  | "validation_failed"
  | "not_found"
  | "insufficient_stock"
  | "expired_batch"
  | "illegal_transition"
  | "unauthorized"
  | "forbidden"
  | "invalid_credentials"
  | "email_taken"
  | "unique_violation"
  | "check_violation"
  | "foreign_key_violation"
  | "already_in_stock"
  | "already_rated"
  | "already_answered"
  | "too_large"
  | "storage_error"
  | "not_payable"
  | "already_paid"
  | "bad_signature"
  | "payment_provider_error"
  | "internal"
  | "network_error"
  | "unknown";

export class ApiError extends Error {
  constructor(
    /** HTTP status, or 0 when the server could not be reached. */
    public status: number,
    public code: ApiErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "ApiError";
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

/** The ApiError code of a failed call, or "unknown". Mirrors errorKey() in lib/db/api.ts. */
export function apiErrorKey(e: unknown): ApiErrorCode {
  return isApiError(e) ? e.code : "unknown";
}

/** True when the person has to sign in again (no session, or it expired). */
export function isAuthError(e: unknown): boolean {
  return isApiError(e) && e.status === 401;
}