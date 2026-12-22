"use client";

import { useSyncExternalStore } from "react";

/*
 * The medicine name behind each alert this device made. An alert from the API
 * only carries medicine_id, and the API has no public route that turns an id
 * back into a name, so the name is kept here, next to the alert id, purely to
 * show the list on "My dwa". It is display text only: nothing is decided from it.
 */
const KEY = "dwa-alert-labels-v1";

export type AlertLabel = { name: string; strength: string | null };
type Labels = Record<string, AlertLabel>;

const EMPTY: Labels = {};
let cache: { raw: string | null; value: Labels } | null = null;
const listeners = new Set<() => void>();

function read(): Labels {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {}
  if (cache && cache.raw === raw) return cache.value;
  let value: Labels = EMPTY;
  try {
    const o: unknown = raw ? JSON.parse(raw) : null;
    if (o && typeof o === "object" && !Array.isArray(o)) {
      value = Object.fromEntries(
        Object.entries(o as Record<string, unknown>).flatMap(([id, v]) => {
          const l = v as Partial<AlertLabel> | null;
          return l && typeof l.name === "string" ? [[id, { name: l.name, strength: typeof l.strength === "string" ? l.strength : null }]] : [];
        }),
      );
    }
  } catch {}
  cache = { raw, value };
  return value;
}

function write(next: Labels) {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
  listeners.forEach((l) => l());
}

export function rememberAlertLabel(alertId: string, label: AlertLabel) {
  write({ ...read(), [alertId]: label });
}

export function forgetAlertLabel(alertId: string) {
  const { [alertId]: _gone, ...rest } = read();
  void _gone;
  write(rest);
}

export function useAlertLabels(): Labels {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      window.addEventListener("storage", cb);
      return () => {
        listeners.delete(cb);
        window.removeEventListener("storage", cb);
      };
    },
    read,
    () => EMPTY,
  );
}
