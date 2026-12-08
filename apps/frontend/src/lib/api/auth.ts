import { apiGet, apiPost } from "./client";
import type { GeoPoint, OpeningHours, Session } from "./types";

export type SignUpInput = {
  full_name: string;
  email: string;
  /** An Algerian mobile, or null. */
  phone: string | null;
  /** 8 to 200 characters. */
  password: string;
  license_number: string;
  /** The licence document as a data URL (readImageAsDataUrl works for any file). PDF, JPEG, PNG or WebP, 5 MB at most. */
  license_file: string;
  pharmacy: {
    name: string;
    wilaya: string;
    commune: string;
    address: string;
    /** A landline is fine here. */
    phone: string | null;
    location: GeoPoint | null;
    opening_hours: OpeningHours;
  };
};

/** POST /auth/sign-in. Sets the dwa_session cookie (12 hours). Wrong email or password: invalid_credentials. */
export function signIn(email: string, password: string) {
  return apiPost<Session>("/auth/sign-in", { email, password });
}

/** POST /auth/sign-up. Creates the account and its pharmacy, then signs the person in. Errors: email_taken, unique_violation. */
export function signUp(input: SignUpInput) {
  return apiPost<Session>("/auth/sign-up", input);
}

/** POST /auth/sign-out. Clears the cookie. */
export function signOut() {
  return apiPost<void>("/auth/sign-out");
}

/**
 * GET /auth/me. Who is signed in. A 401 (unauthorized) means nobody is.
 * Use it once on load instead of reading a saved session.
 */
export function getMe(signal?: AbortSignal) {
  return apiGet<Session>("/auth/me", undefined, signal);
}
