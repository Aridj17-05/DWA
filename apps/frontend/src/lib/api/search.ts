import { apiGet, apiPost } from "./client";
import type { SearchResponse } from "./types";

export type SearchParams = {
  /** The medicine name (required, 1 to 200 characters). */
  q: string;
  /** Send lat and lng together. */
  lat?: number;
  lng?: number;
  /** Default 50000 (50 km). */
  radius_m?: number;
  wilaya?: string;
  commune?: string;
  in_stock?: boolean;
  on_duty?: boolean;
  chifa?: boolean;
  prescription_only?: boolean;
  /** Default true: also search medicines with the same active ingredient. */
  allow_equivalents?: boolean;
  /** 1 to 100, default 20. */
  limit?: number;
  offset?: number;
  /**
   * Default true: the search is recorded for the pharmacists' demand panel. Pass false
   * when it isn't a patient looking for a medicine (autocomplete, pharmacist tools).
   * Later pages (offset > 0) are never recorded.
   */
  log?: boolean;
};

/** GET /search. Public. Pass a signal to cancel the call when the person keeps typing. */
export function searchMedicines(params: SearchParams, signal?: AbortSignal) {
  return apiGet<SearchResponse>("/search", params, signal);
}

export type SearchLogEntry = {
  raw_query: string;
  wilaya?: string | null;
  medicine_id?: string | null;
  lat?: number;
  lng?: number;
  results_count: number;
  found_in_stock: boolean;
};

/** POST /search/log. Fire and forget: a failure here must never get in the way of the search. */
export function logSearch(entry: SearchLogEntry) {
  return apiPost<{ id: number; searched_at: string }>("/search/log", entry).catch(() => undefined);
}
