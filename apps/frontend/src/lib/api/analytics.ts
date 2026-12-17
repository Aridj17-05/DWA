import { apiGet } from "./client";

/*
 * Missed demand for pharmacists (apps/backend/src/analytics). Signed in only.
 * Built from search_logs: anonymous counts, no patient details.
 */

/** Searches that found no stock in the last 30 days, per wilaya and medicine (v_unmet_demand). */
export type UnmetDemandRow = {
  wilaya: string | null;
  /** null when the search matched no catalogue medicine. */
  medicine_id: string | null;
  commercial_name: string | null;
  generic_dci_name: string | null;
  search_count: number;
  unique_users: number;
};

export type UnmetDemandParams = {
  /** Matched without regard to case. */
  wilaya?: string;
  medicine_id?: string;
  /** Default 1. */
  min_searches?: number;
  /** 1 to 200, default 50. */
  limit?: number;
  offset?: number;
};

/** GET /analytics/demand: most searched first. */
export function getUnmetDemand(params: UnmetDemandParams = {}, signal?: AbortSignal) {
  return apiGet<UnmetDemandRow[]>("/analytics/demand", params, signal);
}
