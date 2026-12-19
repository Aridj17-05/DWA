/*
 * Phone and email checks shared by the forms. The phone rules are the same as
 * isAlgerianMobile / normalizePhone in apps/backend/src/phone.ts, so a number
 * the form accepts is one the API accepts.
 */

/** Spaces, dots and dashes people type between digit groups. */
const phoneDigits = (v: string) => v.replace(/[\s.\-()]/g, "");

/** Algerian mobile: 05, 06 or 07 then 8 digits, or the +213 form; "0550 12-34.56" is fine. */
export function validPhone(v: string) {
  return /^(?:0|\+213)[567]\d{8}$/.test(phoneDigits(v));
}

/** Stored form, +213XXXXXXXXX. The API returns phones in this form too. */
export function normalizePhone(v: string) {
  const d = phoneDigits(v);
  return d.startsWith("+213") ? d : `+213${d.slice(1)}`;
}

/** The number as people write it in Algeria, 0XXXXXXXXX, for a form field. */
export const localPhone = (v: string | null | undefined) => (v ?? "").replace(/^\+213/, "0");

export const validEmail = (email: string) => /^\S+@\S+\.\S+$/.test(email.trim());
