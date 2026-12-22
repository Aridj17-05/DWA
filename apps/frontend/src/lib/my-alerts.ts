"use client";

import { useEffect, useSyncExternalStore } from "react";
import { apiErrorKey, getAlert, type Alert } from "./api";
import { forgetAlertLabel } from "./alert-labels";
import { forget, phoneFor, useGuest, type GuestHistory } from "./guest";

/*
 * The alerts and refill reminders this device made, read from GET /alerts/:id
 * (there is no "list my alerts" route, so the ids in guest history are asked
 * for one by one, each with the phone it was made with). One shared copy, so
 * My dwa, the reminders block and the search banner do not each ask again.
 * An id the API no longer knows (wrong phone, deleted, or left from the old
 * demo store) is dropped from guest history. A network failure keeps the
 * list that was already shown.
 */
type State = { key: string; alerts: Alert[]; status: "loading" | "ready" | "error"; error?: unknown };

const LOADING = (key: string): State => ({ key, alerts: [], status: "loading" });
const EMPTY: State = { key: "", alerts: [], status: "ready" };

let state: State = EMPTY;
let inFlight: string | null = null;
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  listeners.forEach((l) => l());
};

const keyOf = (g: GuestHistory) => g.alert_ids.map((id) => `${id}:${phoneFor(g, id) ?? ""}`).join("|");

async function load(g: GuestHistory, key: string, force = false) {
  if (!force && (inFlight === key || (state.key === key && state.status === "ready"))) return;
  inFlight = key;
  if (state.key !== key) set(LOADING(key));
  const results = await Promise.all(
    g.alert_ids.map(async (id) => {
      const phone = phoneFor(g, id);
      if (!phone) return { id, gone: true as const };
      try {
        return { id, alert: await getAlert(id, phone) };
      } catch (e) {
        return apiErrorKey(e) === "not_found" ? { id, gone: true as const } : { id, failed: true as const, error: e };
      }
    }),
  );
  if (inFlight !== key) return;
  inFlight = null;
  const gone = results.filter((r) => "gone" in r).map((r) => r.id);
  if (gone.length) {
    // Dropping ids changes guest history, which starts a fresh load for the shorter list.
    for (const id of gone) {
      forget("alert_ids", id);
      forgetAlertLabel(id);
    }
    return;
  }
  const alerts: Alert[] = [];
  for (const r of results) if ("alert" in r && r.alert) alerts.push(r.alert);
  const failure = results.find((r) => "failed" in r);
  const failed = failure !== undefined;
  set({ key, alerts: failed && state.key === key && state.alerts.length ? state.alerts : alerts, status: failed ? "error" : "ready", error: failure && "error" in failure ? failure.error : undefined });
}

/** Ask the API again (after stopping an alert, or marking a box bought). */
export function refreshAlerts() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("dwa-alerts-refresh"));
}

export function useMyAlerts(): { alerts: Alert[]; status: State["status"]; error: unknown; reload: () => void } {
  const guest = useGuest();
  const key = keyOf(guest);
  useEffect(() => {
    void load(guest, key);
    const again = () => void load(guest, key, true);
    window.addEventListener("dwa-alerts-refresh", again);
    return () => window.removeEventListener("dwa-alerts-refresh", again);
  }, [guest, key]);
  const snap = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => EMPTY,
  );
  if (!guest.alert_ids.length) return { alerts: [], status: "ready", error: undefined, reload: refreshAlerts };
  return snap.key === key ? { alerts: snap.alerts, status: snap.status, error: snap.error, reload: refreshAlerts } : { alerts: [], status: "loading", error: undefined, reload: refreshAlerts };
}
