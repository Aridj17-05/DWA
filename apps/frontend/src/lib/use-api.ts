"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/*
 * Small helpers for reading from the API in a component.
 *
 * useApi(load) runs `load` when the component mounts and again whenever the
 * `load` function itself changes, so build it with useCallback and list what it
 * reads. Pass null to wait (nothing is requested). A call that is no longer
 * wanted (new inputs, or the page was left) is cancelled and its answer ignored.
 *
 *   const load = useCallback((signal) => getPharmacy(id, signal), [id]);
 *   const state = useApi(load);
 *   if (state.status === "loading") return <Skeleton variant="card" />;
 *   if (state.status === "error") return <ErrorPanel error={state.error} onRetry={state.reload} />;
 */

export type ApiState<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ready"; data: T };

type Settled<T> = { load: unknown; round: number; outcome: { ok: true; data: T } | { ok: false; error: unknown } };

export function useApi<T>(load: ((signal: AbortSignal) => Promise<T>) | null): ApiState<T> & { reload: () => void } {
  const [round, setRound] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);

  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setSettled({ load, round, outcome: { ok: true, data } });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setSettled({ load, round, outcome: { ok: false, error } });
      },
    );
    return () => controller.abort();
  }, [load, round]);

  const reload = useCallback(() => setRound((r) => r + 1), []);

  // The answer only counts for the inputs it was asked with; anything else is "loading".
  const current = load && settled && settled.load === load && settled.round === round ? settled.outcome : null;
  const state: ApiState<T> = !load
    ? { status: "idle" }
    : !current
      ? { status: "loading" }
      : current.ok
        ? { status: "ready", data: current.data }
        : { status: "error", error: current.error };
  return { ...state, reload };
}

/** The value, once it has stopped changing for `ms` (for search-as-you-type). */
export function useDebounced<T>(value: T, ms = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

export type PolledState<T> = { status: "loading" } | { status: "error"; error: unknown } | { status: "ready"; data: T };

/*
 * Like useApi, but reads again every `intervalMs` while the tab is visible and
 * when it comes back to the front. The last good answer stays on screen while
 * a new one is on its way, and a failed background read does not replace it.
 * intervalMs = null reads once. load = null waits. keepPolling(data) = false
 * stops the repeat reads (for a reservation that has ended, say).
 */
export function usePolled<T>(
  load: ((signal: AbortSignal) => Promise<T>) | null,
  intervalMs: number | null,
  keepPolling?: (data: T) => boolean,
): PolledState<T> & { reload: () => void } {
  const [round, setRound] = useState(0);
  const latest = useRef<{ data: T } | null>(null);
  const keep = useRef(keepPolling);
  useEffect(() => {
    keep.current = keepPolling;
  });
  const [settled, setSettled] = useState<{ load: unknown; data?: T; error?: unknown; hasData: boolean } | null>(null);

  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    const run = () =>
      load(controller.signal).then(
        (data) => {
          if (controller.signal.aborted) return;
          latest.current = { data };
          setSettled({ load, data, hasData: true });
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          setSettled((prev) => (prev && prev.load === load && prev.hasData ? prev : { load, error, hasData: false }));
        },
      );
    run();
    if (!intervalMs) return () => controller.abort();
    const due = () => document.visibilityState === "visible" && !(latest.current && keep.current && !keep.current(latest.current.data));
    const timer = setInterval(() => due() && run(), intervalMs);
    const onBack = () => due() && run();
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
      controller.abort();
    };
  }, [load, intervalMs, round]);

  const reload = useCallback(() => setRound((r) => r + 1), []);
  const current = load && settled && settled.load === load ? settled : null;
  const state: PolledState<T> = !current ? { status: "loading" } : current.hasData ? { status: "ready", data: current.data as T } : { status: "error", error: current.error };
  return { ...state, reload };
}
