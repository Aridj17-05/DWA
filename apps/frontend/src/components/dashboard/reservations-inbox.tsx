"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing, Check, PackageCheck, X } from "lucide-react";
import {
  advanceReservation,
  apiErrorKey,
  closeReservation,
  isAuthError,
  listPharmacyReservations,
  type Reservation,
  type ReservationDetails,
  type ReservationStatus,
} from "@/lib/api";
import { medName, strengthText } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { useT } from "@/lib/locale";
import { useNow } from "@/lib/use-now";
import { ErrorPanel, Skeleton } from "../states";

/** How often the list is read again while the page is visible. The API has no push channel. */
const POLL_MS = 15_000;

/** The pharmacist's next step for each open status (fn_guard_reservation_transitions). */
const NEXT: Partial<Record<ReservationStatus, { label: MessageKey; run: (id: string) => Promise<Reservation>; closes: boolean }>> = {
  pending_payment: { label: "inbox.confirm", run: (id) => advanceReservation(id, "confirmed_held"), closes: false },
  confirmed_held: { label: "inbox.markReady", run: (id) => advanceReservation(id, "ready_for_pickup"), closes: false },
  ready_for_pickup: { label: "inbox.collected", run: (id) => closeReservation(id, "completed"), closes: true },
};

const STATE_KEY: Partial<Record<ReservationStatus, MessageKey>> = {
  pending_payment: "inbox.stNew",
  confirmed_held: "inbox.stConfirmed",
  ready_for_pickup: "inbox.stReady",
};

const OPEN: ReservationStatus[] = ["pending_payment", "confirmed_held", "ready_for_pickup"];

type Load = { status: "loading" } | { status: "error"; error: unknown } | { status: "ready"; items: ReservationDetails[] };

/*
 * Open "hold it for me" requests for this pharmacy, from the server, oldest
 * first (the earliest holds are handled first). Read again every few seconds
 * and when the tab comes back, so a patient's new reservation shows up without
 * a reload. Collecting takes the boxes off the batch and declining puts them
 * back, so both tell the stock list to load again.
 */
export function ReservationsInbox({ pharmacyId, onStockChanged }: { pharmacyId: string; onStockChanged: () => void }) {
  const now = useNow();
  const { t, intl } = useT();
  const router = useRouter();
  const time = new Intl.DateTimeFormat(intl, { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Algiers" });
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const busyRef = useRef(new Set<string>());
  const [confirming, setConfirming] = useState<string | null>(null);
  // Keeping a reservation puts the keyboard focus back on its decline button.
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    if (confirming !== null || !refocus.current) return;
    document.getElementById(refocus.current)?.focus();
    refocus.current = null;
  }, [confirming]);
  const keep = (id: string) => {
    refocus.current = `decline-${id}`;
    setConfirming(null);
  };
  // Each read gets a number; an answer that isn't the latest is dropped.
  const loadSeq = useRef(0);
  const inFlight = useRef<AbortController | null>(null);
  // What the last read returned, to notice when another device or a patient changed something.
  const lastSeen = useRef<string | null>(null);
  // The latest callback, so a new one from the parent doesn't restart the polling.
  const stockChanged = useRef(onStockChanged);
  useEffect(() => {
    stockChanged.current = onStockChanged;
  });

  /** Reads the list. A failed background read keeps the list on screen; only the first one shows the error. */
  const fetchList = useCallback(() => {
    const seq = ++loadSeq.current;
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    listPharmacyReservations(pharmacyId, controller.signal).then(
      (items) => {
        if (seq !== loadSeq.current) return;
        setLoad({ status: "ready", items });
        // New, collected or cancelled reservations change the reserved boxes in the stock list.
        const seen = items.map((r) => `${r.id}:${r.status}`).join(",");
        if (lastSeen.current !== null && lastSeen.current !== seen) stockChanged.current();
        lastSeen.current = seen;
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (isAuthError(error)) return router.replace("/login");
        if (seq === loadSeq.current) setLoad((prev) => (prev.status === "ready" ? prev : { status: "error", error }));
      },
    );
  }, [pharmacyId, router]);

  useEffect(() => {
    fetchList();
    const visible = () => document.visibilityState === "visible";
    const timer = setInterval(() => visible() && fetchList(), POLL_MS);
    const onBack = () => visible() && fetchList();
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
      inFlight.current?.abort();
    };
  }, [fetchList]);

  const retry = () => {
    setLoad({ status: "loading" });
    fetchList();
  };

  const setBusyFor = (id: string, on: boolean) => {
    if (on) busyRef.current.add(id);
    else busyRef.current.delete(id);
    setBusy(new Set(busyRef.current));
  };

  /** Puts the server's answer in the list (a closed one leaves it), and drops any older read still on its way. */
  const applyResult = (row: Reservation) => {
    loadSeq.current++;
    setLoad((prev) =>
      prev.status !== "ready"
        ? prev
        : {
            status: "ready",
            items: OPEN.includes(row.status) ? prev.items.map((r) => (r.id === row.id ? { ...r, ...row } : r)) : prev.items.filter((r) => r.id !== row.id),
          },
    );
  };

  const act = async (r: ReservationDetails, run: (id: string) => Promise<Reservation>, changesStock: boolean) => {
    if (busyRef.current.has(r.id)) return;
    setConfirming(null);
    setNotice(null);
    setBusyFor(r.id, true);
    try {
      applyResult(await run(r.id));
      if (changesStock) stockChanged.current();
    } catch (e) {
      if (isAuthError(e)) return router.replace("/login");
      const code = apiErrorKey(e);
      // Changed meanwhile (expired, cancelled by the patient, handled on another device): show the server's list.
      if (code === "illegal_transition" || code === "not_found") {
        setNotice(t("inbox.error"));
        fetchList();
      } else {
        setNotice(t(code === "forbidden" ? "common.forbidden" : code === "network_error" ? "common.networkError" : "common.genericError"));
      }
    } finally {
      setBusyFor(r.id, false);
    }
  };

  const items = load.status === "ready" ? load.items : [];
  const waiting = items.filter((r) => r.status === "pending_payment").length;

  return (
    <section id="reservations" className="surface mt-6 scroll-mt-6 rounded-card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
          <BellRing className="size-4 text-green" aria-hidden /> {t("dash.reservations")}
        </h2>
        {/* Always in the page, so a screen reader announces the count even when the first reservation arrives. */}
        <span aria-live="polite" aria-atomic="true">
          {waiting > 0 && <span className="rounded-full bg-green px-2 py-0.5 font-mono text-xs font-medium text-white">{t("inbox.new", { n: waiting })}</span>}
        </span>
        <span className="ms-auto text-xs text-muted">{t("inbox.note")}</span>
      </div>
      {notice && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {notice}
        </p>
      )}

      {load.status === "loading" ? (
        <Skeleton variant="list" count={2} className="mt-4" />
      ) : load.status === "error" ? (
        apiErrorKey(load.error) === "forbidden" ? (
          <p role="alert" className="mt-4 rounded-xl bg-paper px-4 py-6 text-center text-sm">
            {t("common.forbidden")}
          </p>
        ) : (
          <ErrorPanel error={load.error} onRetry={retry} />
        )
      ) : items.length === 0 ? (
        <p className="mt-4 rounded-xl bg-paper px-4 py-6 text-center text-sm text-muted">{t("inbox.empty")}</p>
      ) : (
        <ul className="mt-4 divide-y divide-line/70" aria-live="polite">
          {items.map((r) => {
            const next = NEXT[r.status];
            const late = now !== null && r.hold_expires_at !== null && now.getTime() > Date.parse(r.hold_expires_at);
            const rowBusy = busy.has(r.id);
            return (
              <li key={r.id} aria-busy={rowBusy} className={`row-in flex flex-wrap items-center gap-x-4 gap-y-2 py-3 ${r.status === "pending_payment" ? "toast-in" : ""}`}>
                <span dir="ltr" className="font-mono text-sm font-semibold tracking-widest text-green">
                  {r.pickup_code}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {r.quantity} × {medName({ commercial_name: r.medicine_name })} <span className="font-mono text-xs text-muted">{strengthText(r.medicine_strength)}</span>
                    {/* Spacing outside, dir="ltr" inside: on a left-to-right element "ms" would be its left side, the wrong one in Arabic. */}
                    <span className="ms-1.5 font-mono text-[11px] text-muted">
                      <span dir="ltr" className="whitespace-nowrap">
                        ({r.batch_barcode})
                      </span>
                    </span>
                  </span>
                  {r.hold_expires_at && (
                    <span className="block text-xs text-muted">
                      {t("inbox.hold", { time: time.format(Date.parse(r.hold_expires_at)) })}
                      {late && <span className="ms-1 font-medium text-danger">· {t("inbox.overdue")}</span>}
                    </span>
                  )}
                </span>
                <span className="text-xs text-muted">{STATE_KEY[r.status] ? t(STATE_KEY[r.status]!) : ""}</span>
                {confirming === r.id ? (
                  <span className="flex items-center gap-2 text-xs" onKeyDown={(e) => e.key === "Escape" && keep(r.id)}>
                    <span className="text-muted">{t("inbox.declineConfirm")}</span>
                    <button type="button" onClick={() => void act(r, (id) => closeReservation(id, "cancelled"), true)} disabled={rowBusy} className="h-8 rounded-lg bg-danger px-2.5 font-medium text-white disabled:opacity-50">
                      {t("inbox.declineYes")}
                    </button>
                    {/* Focus lands on the safe answer, so a stray Enter doesn't decline. */}
                    <button type="button" autoFocus onClick={() => keep(r.id)} className="h-8 rounded-lg px-2 font-medium text-muted hover:text-ink">
                      {t("inbox.keep")}
                    </button>
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5">
                    {next && (
                      <button
                        type="button"
                        onClick={() => void act(r, next.run, next.closes)}
                        disabled={rowBusy}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-green px-3 text-xs font-medium text-white hover:bg-green-700 disabled:opacity-50"
                      >
                        {r.status === "ready_for_pickup" ? <PackageCheck className="size-3.5" aria-hidden /> : <Check className="size-3.5" aria-hidden />}
                        {t(next.label)}
                      </button>
                    )}
                    <button
                      type="button"
                      id={`decline-${r.id}`}
                      onClick={() => setConfirming(r.id)}
                      disabled={rowBusy}
                      aria-label={t("inbox.decline", { code: r.pickup_code ?? "" })}
                      className="grid size-8 place-items-center rounded-lg text-muted ring-1 ring-line hover:bg-danger-soft hover:text-danger disabled:opacity-50"
                    >
                      <X className="size-3.5" />
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
