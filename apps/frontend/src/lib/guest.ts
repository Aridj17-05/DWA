"use client";

import { useSyncExternalStore } from "react";
import { normalizePhone } from "./phone";

/*
 * What this device remembers about the guest. Patients have no account, so
 * the only link between a person and their reservations, prescriptions and
 * alerts is this list of ids in the browser's localStorage, together with the
 * phone number the API asks for on every patient call.
 *
 * This is the ONLY thing the patient side keeps on the device. Everything
 * else (stock, reservations, payments...) comes from the API.
 *
 * The key and the first five fields are the ones the previous version wrote
 * (dwa-guest-v1), so a returning guest keeps their history. item_phones and
 * deposits are new; an old record without them still loads.
 */

const KEY = "dwa-guest-v1";

export type GuestHistory = {
  full_name: string | null;
  /** The last phone used, in the +213XXXXXXXXX form. */
  phone: string | null;
  reservation_ids: string[];
  prescription_ids: string[];
  alert_ids: string[];
  /** The phone each prescription or alert was made with (ids are phone-bound on the API). */
  item_phones: Record<string, string>;
  /** reservation id → payment id of its deposit, so the reservation page can ask GET /payments/:id. */
  deposits: Record<string, string>;
};

const EMPTY: GuestHistory = { full_name: null, phone: null, reservation_ids: [], prescription_ids: [], alert_ids: [], item_phones: {}, deposits: {} };

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const stringMap = (v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string"))
    : {};

function parse(v: unknown): GuestHistory | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return {
    full_name: typeof o.full_name === "string" ? o.full_name : null,
    phone: typeof o.phone === "string" ? o.phone : null,
    reservation_ids: strings(o.reservation_ids),
    prescription_ids: strings(o.prescription_ids),
    alert_ids: strings(o.alert_ids),
    item_phones: stringMap(o.item_phones),
    deposits: stringMap(o.deposits),
  };
}

// The snapshot must be the same object until the stored text changes, or React re-renders forever.
let cache: { raw: string | null; value: GuestHistory } | null = null;
const listeners = new Set<() => void>();

/** The current history. Safe to call outside React (event handlers). */
export function readGuest(): GuestHistory {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {}
  if (cache && cache.raw === raw) return cache.value;
  let value: GuestHistory | null = null;
  try {
    value = raw ? parse(JSON.parse(raw)) : null;
  } catch {}
  if (raw && !value) {
    // Malformed or tampered: drop it rather than crash.
    try {
      localStorage.removeItem(KEY);
    } catch {}
    raw = null;
  }
  cache = { raw, value: value ?? EMPTY };
  return cache.value;
}

function write(next: GuestHistory) {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage blocked or full: the API already has the data, only this device's list is lost.
  }
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

export function useGuest(): GuestHistory {
  return useSyncExternalStore(subscribe, readGuest, () => EMPTY);
}

/** Newest first, no duplicates. */
const addFirst = (list: string[], id: string) => [id, ...list.filter((x) => x !== id)];

type Contact = { full_name?: string | null; phone?: string | null };

function withContact(g: GuestHistory, c: Contact): GuestHistory {
  return { ...g, full_name: c.full_name?.trim() || g.full_name, phone: c.phone ? normalizePhone(c.phone) : g.phone };
}

/** Remember the name and phone just typed, to fill the next form. */
export function rememberContact(c: Contact) {
  write(withContact(readGuest(), c));
}

export function rememberReservation(id: string, c: Contact = {}) {
  const g = withContact(readGuest(), c);
  write({ ...g, reservation_ids: addFirst(g.reservation_ids, id) });
}

export function rememberPrescription(id: string, c: Contact & { phone: string }) {
  const g = withContact(readGuest(), c);
  write({ ...g, prescription_ids: addFirst(g.prescription_ids, id), item_phones: { ...g.item_phones, [id]: normalizePhone(c.phone) } });
}

export function rememberAlert(id: string, c: Contact & { phone: string }) {
  const g = withContact(readGuest(), c);
  write({ ...g, alert_ids: addFirst(g.alert_ids, id), item_phones: { ...g.item_phones, [id]: normalizePhone(c.phone) } });
}

export function rememberDeposit(reservationId: string, paymentId: string) {
  const g = readGuest();
  write({ ...g, deposits: { ...g.deposits, [reservationId]: paymentId } });
}

/** Take an id out of the list (the API says it no longer exists). */
export function forget(kind: "reservation_ids" | "prescription_ids" | "alert_ids", id: string) {
  const g = readGuest();
  const { [id]: _phone, ...item_phones } = g.item_phones;
  const { [id]: _deposit, ...deposits } = g.deposits;
  void _phone;
  void _deposit;
  write({ ...g, [kind]: g[kind].filter((x) => x !== id), item_phones, deposits });
}

/** The phone to send with a call about this prescription or alert: the one it was made with. */
export const phoneFor = (g: GuestHistory, id: string): string | null => g.item_phones[id] ?? g.phone;
