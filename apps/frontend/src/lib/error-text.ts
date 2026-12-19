import { apiErrorKey } from "./api/errors";
import type { T } from "./i18n";

/*
 * The message to show for a failed API call. The server's own text is never
 * shown (it is English and can hold internal details): the page picks a
 * translated message from the error code.
 */
export function errorText(t: T, e: unknown): string {
  const code = apiErrorKey(e);
  if (code === "network_error") return t("common.networkError");
  if (code === "insufficient_stock" || code === "expired_batch") return t("res.goneError");
  return t("common.genericError");
}

/** The API says it does not know this id (deleted, wrong phone, or from the old demo store). */
export const isNotFound = (e: unknown) => apiErrorKey(e) === "not_found";
