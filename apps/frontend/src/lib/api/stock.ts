import { apiDelete, apiGet, apiPatch, apiPost } from "./client";
import type { CatalogueMedicine, ISODate, StockBatch } from "./types";

/*
 * The pharmacist's stock (apps/backend/src/stock/stock.routes.ts). Every call
 * needs the session cookie; the server checks the pharmacy or batch belongs to
 * the signed-in pharmacist (401 signed out, 403 someone else's, 404 unknown).
 */

/** Limits the server enforces (stock.routes.ts). */
export const MAX_BOXES = 100_000;
export const MEDICINE_QUERY_MIN = 2;
export const MEDICINE_QUERY_MAX = 100;
export const MEDICINE_LIMIT_MAX = 50;

export type NewBatchInput = {
  medicine_id: string;
  /** 1 to 64 characters. Unique per medicine in a pharmacy (else 409 unique_violation). */
  batch_barcode: string;
  /** Today in Algeria or later (else 400 validation_failed). */
  expiry_date: ISODate;
  /** 0 to 100,000. */
  total_quantity: number;
  /** On or before the expiry date. */
  production_date?: ISODate | null;
  price_dzd?: number | null;
  /** The server uses 5 when it is left out. */
  low_stock_threshold?: number;
};

/** GET /pharmacies/:id/stock. Sorted by medicine name, then soonest expiry. */
export function listStock(pharmacyId: string, signal?: AbortSignal) {
  return apiGet<StockBatch[]>(`/pharmacies/${encodeURIComponent(pharmacyId)}/stock`, undefined, signal);
}

/** POST /pharmacies/:id/stock. Answers 201 with the new batch. */
export function addBatch(pharmacyId: string, batch: NewBatchInput) {
  return apiPost<StockBatch>(`/pharmacies/${encodeURIComponent(pharmacyId)}/stock`, {
    ...batch,
    low_stock_threshold: batch.low_stock_threshold ?? 5,
  });
}

/**
 * PATCH /stock/:id. Sets how many boxes are on the shelf and answers with the
 * updated batch. Below the reserved boxes: 409 check_violation.
 */
export function setBatchTotal(stockId: string, total: number) {
  return apiPatch<StockBatch>(`/stock/${encodeURIComponent(stockId)}`, { total_quantity: total });
}

/**
 * DELETE /stock/:id. Answers with the deleted batch. A batch that reservations
 * point at can't go: 409 foreign_key_violation (set its quantity to 0 instead).
 */
export function deleteBatch(stockId: string) {
  return apiDelete<StockBatch>(`/stock/${encodeURIComponent(stockId)}`);
}

/**
 * GET /medicines. The national catalogue, for the "add a batch" picker and the
 * scanner: by brand or active ingredient (typos allowed), or by exact EAN
 * barcode, which then comes first. q is 2 to 100 characters, limit 1 to 50.
 */
export function searchCatalogue(q: string, limit = 20, signal?: AbortSignal) {
  const query = q.trim();
  return apiGet<CatalogueMedicine[]>("/medicines", { q: query, limit: Math.min(Math.max(1, Math.floor(limit)), MEDICINE_LIMIT_MAX) }, signal);
}
