"use client";

import { useCallback } from "react";
import { searchMedicines, type MatchedMedicine } from "@/lib/api";
import { useApi, useDebounced } from "./use-api";

/*
 * Medicine names to suggest while someone types. The API has no autocomplete
 * route, so this asks GET /search for a single result row: the answer's
 * matched_medicines (up to 10, ranked by name similarity) is what we use.
 * Asking waits until typing pauses and needs 2 letters. log: false keeps these
 * half-typed names out of the pharmacists' demand panel.
 */
export const MIN_SUGGEST_CHARS = 2;

export function useMedicineSuggestions(input: string, max = 5): { items: MatchedMedicine[]; pending: boolean; error: unknown } {
  const typed = input.trim();
  const term = useDebounced(typed, 350);
  const load = useCallback((signal: AbortSignal) => searchMedicines({ q: term, limit: 1, allow_equivalents: false, log: false }, signal), [term]);
  const state = useApi(term.length >= MIN_SUGGEST_CHARS ? load : null);
  const items = state.status === "ready" && typed.length >= MIN_SUGGEST_CHARS ? state.data.matched_medicines.slice(0, max) : [];
  const pending = typed.length >= MIN_SUGGEST_CHARS && (term !== typed || state.status === "loading");
  // A failed read is reported, so "nothing matches" is never shown when the server could not be asked.
  const error = state.status === "error" && term === typed ? state.error : null;
  return { items, pending, error };
}
