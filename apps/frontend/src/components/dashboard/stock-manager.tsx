"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing, ExternalLink, FileText, LogOut, Minus, Package, Plus, Search, ShieldAlert, Trash2, TriangleAlert, X } from "lucide-react";
import {
  MAX_BOXES,
  apiErrorKey,
  deleteBatch,
  isAuthError,
  listStock,
  setBatchTotal,
  signOut,
  type CatalogueMedicine,
  type OwnedPharmacy,
  type Session,
  type StockBatch,
} from "@/lib/api";
import { agoText, dciText, fmtPrice, medName, minutesSince, strengthText } from "@/lib/format";
import { useT } from "@/lib/locale";
import type { MessageKey } from "@/lib/i18n";
import { LanguageSwitcher } from "../language-switcher";
import { useNow } from "@/lib/use-now";
import { LogoMark } from "../logo";
import { StatusBadge } from "../status";
import { EmptyState, ErrorPanel, Skeleton } from "../states";
import { AddBatchDialog } from "./add-batch-dialog";
import { DemandPanel } from "./demand-panel";
import { DutyShifts } from "./duty-shifts";
import { PharmacySettings } from "./pharmacy-settings";
import { PrescriptionsInbox } from "./prescriptions-inbox";
import { ScanDialog } from "./scan-dialog";
import { ReferDialog } from "./refer-dialog";
import { ReservationsInbox } from "./reservations-inbox";

const EXPIRY_WINDOW_DAYS = 90;
type Filter = "all" | "attention" | "low" | "out" | "expiring";
type Load = { status: "loading" } | { status: "error"; error: unknown } | { status: "ready"; batches: StockBatch[] };
type Notice = { text: string; action?: { label: string; run: () => void } };

export function StockManager({ session, onSessionChange }: { session: Session; onSessionChange: () => void }) {
  const { t } = useT();
  const router = useRouter();
  const [picked, setPicked] = useState<string | null>(null);
  const pharmacy = session.pharmacies.find((p) => p.id === picked) ?? session.pharmacies[0];

  const out = async () => {
    // Clears the httpOnly cookie. Leave anyway if the server cannot be reached: the cookie expires by itself.
    await signOut().catch(() => undefined);
    router.replace("/login");
    router.refresh();
  };

  if (!pharmacy) {
    return (
      <div className="grid min-h-dvh place-items-center bg-paper px-6 text-center">
        <div>
          <p className="font-display text-2xl font-semibold">{t("dash.noPharmacy")}</p>
          <button type="button" onClick={out} className="mt-4 text-sm font-medium text-green underline underline-offset-4">
            {t("dash.signOut")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh bg-paper">
      {/* Side rail */}
      <aside className="dusk-band sticky top-0 hidden h-dvh w-64 shrink-0 flex-col p-5 lg:flex">
        <Link href="/" className="flex items-center gap-2 text-dusk-mint">
          <LogoMark className="size-7 [--color-paper:var(--color-dusk)]" />
          <span className="font-display text-xl font-bold text-dusk-ink">dwa</span>
          <span className="ms-1 rounded-md bg-white/10 px-1.5 py-0.5 text-[11px] font-medium text-dusk-muted">{t("dash.pharmacist")}</span>
        </Link>
        <div className="night-card mt-8 rounded-xl p-4">
          <PharmacyPicker pharmacies={session.pharmacies} value={pharmacy.id} onChange={setPicked} />
          <p className="text-sm text-dusk-muted">
            {pharmacy.commune}, {pharmacy.wilaya}
          </p>
          <PharmacySettings pharmacy={pharmacy} onSaved={onSessionChange} />
          <p className="mt-3 border-t border-white/10 pt-3 text-xs text-dusk-muted">
            {t("dash.signedInAs", { name: session.user.full_name })}
            <span className="block truncate" dir="ltr">
              {session.user.email}
            </span>
          </p>
        </div>
        <nav aria-label={t("dash.navLabel")} className="mt-6 space-y-1 text-sm">
          <a href="#stock" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-dusk-muted hover:bg-white/5 hover:text-dusk-ink">
            <Package className="size-4" aria-hidden /> {t("dash.stock")}
          </a>
          <a href="#reservations" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-dusk-muted hover:bg-white/5 hover:text-dusk-ink">
            <BellRing className="size-4" aria-hidden /> {t("dash.reservations")}
          </a>
          <a href="#prescriptions" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-dusk-muted hover:bg-white/5 hover:text-dusk-ink">
            <FileText className="size-4" aria-hidden /> {t("rxi.title")}
          </a>
          <Link href={`/pharmacy/${pharmacy.id}`} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-dusk-muted hover:bg-white/5 hover:text-dusk-ink">
            <ExternalLink className="size-4 rtl:-scale-x-100" aria-hidden /> {t("dash.publicPage")}
          </Link>
        </nav>
        <button type="button" onClick={out} className="mt-auto flex items-center gap-2.5 rounded-lg px-3 py-2 text-start text-sm text-dusk-muted hover:bg-white/5 hover:text-dusk-ink">
          <LogOut className="size-4 rtl:-scale-x-100" aria-hidden /> {t("dash.signOut")}
        </button>
        <div className="mt-3">
          <LanguageSwitcher />
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 sm:py-8">
        {/* Small screens: the rail is hidden, so its essentials live here. */}
        <div className="mb-4 flex flex-wrap items-center gap-3 lg:hidden">
          <Link href="/" className="text-green" aria-label={t("nav.homeLabel")}>
            <LogoMark className="size-7" />
          </Link>
          <PharmacyPicker pharmacies={session.pharmacies} value={pharmacy.id} onChange={setPicked} light />
          <span className="ms-auto">
            <PharmacySettings pharmacy={pharmacy} onSaved={onSessionChange} light />
          </span>
          <button type="button" onClick={out} className=" inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-muted ring-1 ring-line hover:text-ink">
            <LogOut className="size-4 rtl:-scale-x-100" aria-hidden /> {t("dash.signOut")}
          </button>
        </div>
        <Board key={pharmacy.id} pharmacy={pharmacy} session={session} />
      </main>
    </div>
  );
}

function PharmacyPicker({ pharmacies, value, onChange, light = false }: { pharmacies: OwnedPharmacy[]; value: string; onChange: (id: string) => void; light?: boolean }) {
  const { t } = useT();
  const current = pharmacies.find((p) => p.id === value)!;
  if (pharmacies.length < 2) return <p className={`font-semibold ${light ? "text-ink" : ""}`}>{current.name}</p>;
  return (
    <label className="block">
      <span className="sr-only">{t("dash.pickPharmacy")}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={`w-full rounded-lg px-2 py-1 font-semibold outline-none focus:ring-2 focus:ring-dusk-mint ${light ? "bg-surface text-ink ring-1 ring-line" : "bg-white/10 text-dusk-ink"}`}>
        {pharmacies.map((p) => (
          <option key={p.id} value={p.id} className="text-ink">
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function Board({ pharmacy, session }: { pharmacy: OwnedPharmacy; session: Session }) {
  const { t, intl } = useT();
  const router = useRouter();
  const dateFmt = new Intl.DateTimeFormat(intl, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const now = useNow();
  const nowMs = now?.getTime() ?? null;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  // Batches with a request in flight: their buttons are disabled. The ref is
  // the synchronous guard, so a double click can't send two requests.
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const busyRef = useRef(new Set<string>());
  const [confirming, setConfirming] = useState<string | null>(null);
  // Changing one's mind about a delete puts the keyboard focus back on that row's delete button.
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    if (confirming !== null || !refocus.current) return;
    document.getElementById(refocus.current)?.focus();
    refocus.current = null;
  }, [confirming]);
  const keep = (id: string) => {
    refocus.current = `delete-${id}`;
    setConfirming(null);
  };
  const [adding, setAdding] = useState<{ key: number; medicine?: CatalogueMedicine } | null>(null);
  // Each list load gets a number; an answer that isn't the latest is dropped.
  const loadSeq = useRef(0);

  const verification = session.verification;

  const fetchStock = useCallback(() => {
    const seq = ++loadSeq.current;
    const controller = new AbortController();
    listStock(pharmacy.id, controller.signal).then(
      (batches) => {
        if (seq === loadSeq.current) setLoad({ status: "ready", batches });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (isAuthError(error)) return router.replace("/login");
        if (seq === loadSeq.current) setLoad({ status: "error", error });
      },
    );
    return controller;
  }, [pharmacy.id, router]);

  useEffect(() => {
    const controller = fetchStock();
    return () => controller.abort();
  }, [fetchStock]);

  const reload = () => void fetchStock();
  const retry = () => {
    setLoad({ status: "loading" });
    reload();
  };

  /** Puts the server's copy of a batch in the list, and drops any older list load still on its way. */
  const replaceRow = (row: StockBatch) => {
    loadSeq.current++;
    setLoad((prev) => (prev.status === "ready" ? { status: "ready", batches: prev.batches.map((b) => (b.id === row.id ? row : b)) } : prev));
  };

  const setBusyFor = (id: string, on: boolean) => {
    if (on) busyRef.current.add(id);
    else busyRef.current.delete(id);
    setBusy(new Set(busyRef.current));
  };

  /** The message for a failed stock request; null when the person was sent to sign in. */
  const failure = (e: unknown, specific: Partial<Record<string, MessageKey>> = {}): string | null => {
    if (isAuthError(e)) {
      router.replace("/login");
      return null;
    }
    const code = apiErrorKey(e);
    const key = specific[code] ?? (code === "forbidden" ? "common.forbidden" : code === "network_error" ? "common.networkError" : "common.genericError");
    return t(key);
  };

  /** Sets a batch's total on the server. Resolves with the server's copy, or null if it failed. */
  const setTotal = async (s: StockBatch, total: number): Promise<StockBatch | null> => {
    if (busyRef.current.has(s.id)) return null;
    setNotice(null);
    if (!Number.isInteger(total) || total < 0) {
      setNotice({ text: t("dash.qtyInvalid") });
      return null;
    }
    if (total > MAX_BOXES) {
      setNotice({ text: t("dash.qtyMax", { n: MAX_BOXES }) });
      return null;
    }
    setBusyFor(s.id, true);
    try {
      const row = await setBatchTotal(s.id, total);
      replaceRow(row);
      return row;
    } catch (e) {
      const text = failure(e, { check_violation: "dash.qtyError", validation_failed: "dash.qtyInvalid" });
      if (text) setNotice({ text });
      // Gone in the meantime (deleted elsewhere): show the server's list again.
      if (apiErrorKey(e) === "not_found") reload();
      return null;
    } finally {
      setBusyFor(s.id, false);
    }
  };

  /** A typed quantity: empty or invalid input puts the old value back instead of wiping the stock. */
  const commitTyped = (input: HTMLInputElement, s: StockBatch) => {
    const raw = input.value.trim();
    const n = Number(raw);
    if (raw === "" || !Number.isInteger(n) || n < 0 || n > MAX_BOXES) {
      input.value = String(s.total_quantity);
      if (raw !== "") setNotice({ text: n > MAX_BOXES ? t("dash.qtyMax", { n: MAX_BOXES }) : t("dash.qtyInvalid") });
      return;
    }
    if (n !== s.total_quantity) {
      // Show the server's value again if it refuses (for example below the reserved boxes).
      void setTotal(s, n).then((row) => {
        if (!row) input.value = String(s.total_quantity);
      });
    }
  };

  const remove = async (s: StockBatch) => {
    if (busyRef.current.has(s.id)) return;
    setConfirming(null);
    setNotice(null);
    setBusyFor(s.id, true);
    try {
      await deleteBatch(s.id);
      // The server confirmed it: take the row out now, then load the list again.
      loadSeq.current++;
      setLoad((prev) => (prev.status === "ready" ? { status: "ready", batches: prev.batches.filter((b) => b.id !== s.id) } : prev));
      reload();
    } catch (e) {
      if (apiErrorKey(e) === "foreign_key_violation") {
        // Reservations point at it, so it stays; emptying it is the supported way out,
        // but only once no boxes are held (the server refuses a total below the reserved ones).
        const action = s.reserved_quantity === 0 ? { label: t("dash.setZero"), run: () => void setTotal(s, 0) } : undefined;
        setNotice({ text: t("dash.deleteBlocked"), action });
      } else {
        const text = failure(e);
        if (text) setNotice({ text });
        if (apiErrorKey(e) === "not_found") reload();
      }
    } finally {
      setBusyFor(s.id, false);
    }
  };

  // The add dialog leaves the page as soon as it closes, so Radix can't give the focus back: do it here.
  const addOpener = useRef<HTMLElement | null>(null);
  const openAdd = (medicine?: CatalogueMedicine) => {
    addOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAdding((prev) => ({ key: (prev?.key ?? 0) + 1, medicine }));
  };
  useEffect(() => {
    const opener = addOpener.current;
    if (adding !== null || !opener) return;
    addOpener.current = null;
    // Opened from the scan dialog, the opener has gone with it: then the focus stays where Radix leaves it.
    if (opener.isConnected) opener.focus();
  }, [adding]);

  const batches = load.status === "ready" ? load.batches : [];
  // Whole calendar days in Algiers (UTC+1, no summer time): a batch expiring tomorrow is "1 d", today "0 d".
  const today = nowMs === null ? null : Date.parse(new Date(nowMs + 3_600_000).toISOString().slice(0, 10));
  const daysLeft = (iso: string) => (today === null ? Infinity : Math.round((Date.parse(iso) - today) / 86_400_000));
  // "Expiring" is a 90-day warning window; whether a batch has expired comes from the server (is_expired).
  const isExpiring = (s: StockBatch) => s.total_quantity > 0 && (s.is_expired || daysLeft(s.expiry_date) <= EXPIRY_WINDOW_DAYS);

  const counts = {
    all: batches.length,
    low: batches.filter((s) => s.stock_status === "low_stock").length,
    out: batches.filter((s) => s.stock_status === "out_of_stock").length,
    expiring: batches.filter(isExpiring).length,
  };
  const attention = counts.low + counts.out + counts.expiring;

  // The server already sorts by medicine name, then soonest expiry.
  const visible = batches
    .filter((s) => !q || (s.medicine_name + " " + s.generic_dci_name).toLowerCase().includes(q.toLowerCase()))
    .filter((s) => {
      const st = s.stock_status;
      if (filter === "low") return st === "low_stock";
      if (filter === "out") return st === "out_of_stock";
      if (filter === "expiring") return isExpiring(s);
      if (filter === "attention") return st !== "in_stock" || isExpiring(s);
      return true;
    });

  return (
    <>
      {verification && verification.status !== "verified" && (
        <div className={`mb-4 flex items-start gap-3 rounded-xl px-4 py-3 text-sm ${verification.status === "rejected" ? "bg-danger-soft text-danger" : "bg-amber-soft text-amber-ink"}`}>
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{verification.status === "rejected" ? t("dash.rejected", { reason: verification.rejection_reason ?? "" }) : t("dash.pending", { license: verification.license_number })}</p>
        </div>
      )}

      <header className="flex flex-wrap items-center gap-4">
        <div className="me-auto">
          <h1 id="stock" className="scroll-mt-6 font-display text-3xl font-semibold tracking-tight">
            {t("dash.stock")}
          </h1>
        </div>
        <DutyShifts pharmacyId={pharmacy.id} />
        <ScanDialog batches={batches} disabled={load.status !== "ready"} onIncrement={(s) => setTotal(s, s.total_quantity + 1)} onNewBatch={(m) => openAdd(m)} />
        <button type="button" onClick={() => openAdd()} className="flex h-10 items-center gap-2 rounded-xl bg-green px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-green-700">
          <Plus className="size-4" aria-hidden /> {t("dash.add")}
        </button>
      </header>
      {adding && (
        <AddBatchDialog
          key={adding.key}
          pharmacyId={pharmacy.id}
          open
          onOpenChange={(o) => !o && setAdding(null)}
          initialMedicine={adding.medicine}
          onCreated={reload}
        />
      )}

      <div className="grid gap-x-6 xl:grid-cols-2">
        <ReservationsInbox pharmacyId={pharmacy.id} onStockChanged={reload} />
        <DemandPanel pharmacy={pharmacy} stock={load.status === "ready" ? load.batches : null} />
      </div>
      <PrescriptionsInbox pharmacy={pharmacy} />

      {/* Tiles double as filters */}
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label={t("dash.carried")} value={load.status === "ready" ? counts.all : null} active={filter === "all"} onClick={() => setFilter("all")} />
        <Tile label={t("dash.lowTile")} value={load.status === "ready" ? counts.low : null} tone="amber" active={filter === "low"} onClick={() => setFilter("low")} />
        <Tile label={t("dash.outTile")} value={load.status === "ready" ? counts.out : null} tone="danger" active={filter === "out"} onClick={() => setFilter("out")} />
        <Tile label={t("dash.expiring", { n: EXPIRY_WINDOW_DAYS })} value={nowMs === null || load.status !== "ready" ? null : counts.expiring} tone="amber" active={filter === "expiring"} onClick={() => setFilter("expiring")} />
      </div>

      {attention > 0 && filter === "all" && (
        <button type="button" onClick={() => setFilter("attention")} className="mt-4 flex w-full items-center gap-3 rounded-xl bg-amber-soft px-4 py-3 text-start text-sm text-amber-ink">
          <TriangleAlert className="size-4 shrink-0" aria-hidden />
          <span className="flex-1">
            <strong>{t("dash.attention", { n: attention })}</strong> {t("dash.attentionBody")}
          </span>
          <span className="font-medium underline underline-offset-4">{t("dash.showThem")}</span>
        </button>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <label className="flex h-10 w-full items-center gap-2 rounded-xl bg-surface px-3 ring-1 ring-line focus-within:ring-2 focus-within:ring-green sm:w-72">
          <Search className="size-4 text-muted" aria-hidden />
          <span className="sr-only">{t("dash.searchStock")}</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("dash.searchStock")} className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted" />
        </label>
        {filter !== "all" && (
          <button type="button" onClick={() => setFilter("all")} className="inline-flex items-center gap-1.5 rounded-full bg-ink px-3 py-1.5 text-xs font-medium text-paper">
            {t("dash.showing", { filter: filter === "attention" ? t("dash.f.attention") : filter === "low" ? t("dash.f.low") : filter === "out" ? t("dash.f.out") : t("dash.f.expiring") })}
            <X className="size-3" aria-hidden />
          </button>
        )}
      </div>
      {notice && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          <p className="flex-1">{notice.text}</p>
          {notice.action && (
            <button
              type="button"
              onClick={() => {
                const run = notice.action!.run;
                setNotice(null);
                run();
              }}
              className="font-medium underline underline-offset-4"
            >
              {notice.action.label}
            </button>
          )}
        </div>
      )}

      <div className="surface relative mt-4 overflow-x-auto rounded-card">
        {load.status === "loading" ? (
          <Skeleton variant="row" count={5} />
        ) : load.status === "error" ? (
          apiErrorKey(load.error) === "forbidden" ? (
            <p role="alert" className="px-6 py-12 text-center font-medium">
              {t("common.forbidden")}
            </p>
          ) : (
            <ErrorPanel error={load.error} onRetry={retry} />
          )
        ) : batches.length === 0 ? (
          <EmptyState icon={<Package className="size-5" />} title={t("dash.empty")} description={t("dash.addFirst")} actionLabel={t("dash.add")} onAction={() => openAdd()} />
        ) : visible.length === 0 ? (
          <EmptyState icon={<Search className="size-5" />} title={t("dash.nothing")} description={t("dash.noMatch")} />
        ) : (
          <table className="w-full min-w-[860px] text-start text-sm">
            <thead className="text-xs text-muted">
              <tr className="border-b border-line">
                <th className="px-5 py-3 text-start font-medium">{t("dash.colMedicine")}</th>
                <th className="px-5 py-3 text-start font-medium">{t("dash.colBatch")}</th>
                <th className="px-5 py-3 text-start font-medium">{t("dash.colQty")}</th>
                <th className="px-5 py-3 text-start font-medium">{t("dash.colStatus")}</th>
                <th className="px-5 py-3 text-start font-medium">{t("dash.colExpiry")}</th>
                <th className="px-5 py-3 text-start font-medium">{t("dash.colPrice")}</th>
                <th className="px-5 py-3 text-start font-medium">{t("dash.colUpdated")}</th>
                <th className="px-5 py-3">
                  <span className="sr-only">{t("dash.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/70">
              {visible.map((s, i) => {
                const name = medName({ commercial_name: s.medicine_name });
                const days = daysLeft(s.expiry_date);
                const expiring = isExpiring(s);
                const rowBusy = busy.has(s.id);
                return (
                  <tr key={s.id} aria-busy={rowBusy} className="row-in" style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}>
                    <td className="px-5 py-3">
                      <p className="font-medium">
                        {name} <span className="font-mono text-xs text-muted">{strengthText(s.strength)}</span>
                      </p>
                      <p className="text-xs text-muted">{dciText(s)}</p>
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-muted" dir="ltr">
                      {s.batch_barcode}
                    </td>
                    <td className="px-5 py-3">
                      <div className="inline-flex items-center rounded-lg bg-surface ring-1 ring-line">
                        <button type="button" onClick={() => void setTotal(s, s.total_quantity - 1)} disabled={rowBusy || s.total_quantity <= s.reserved_quantity} aria-label={t("dash.oneLess", { name })} className="grid size-9 place-items-center rounded-s-lg text-muted hover:bg-paper hover:text-ink disabled:opacity-30">
                          <Minus className="size-3.5" />
                        </button>
                        <input
                          key={s.updated_at}
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={MAX_BOXES}
                          defaultValue={s.total_quantity}
                          disabled={rowBusy}
                          onBlur={(e) => commitTyped(e.currentTarget, s)}
                          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                          aria-label={t("dash.qtyOf", { name })}
                          className="qty-input h-9 w-16 bg-transparent text-center font-mono nums outline-none"
                        />
                        <button type="button" onClick={() => void setTotal(s, s.total_quantity + 1)} disabled={rowBusy || s.total_quantity >= MAX_BOXES} aria-label={t("dash.oneMore", { name })} className="grid size-9 place-items-center rounded-e-lg text-muted hover:bg-paper hover:text-ink disabled:opacity-30">
                          <Plus className="size-3.5" />
                        </button>
                      </div>
                      {s.reserved_quantity > 0 && <p className="mt-1 text-xs text-muted">{t("dash.reserved", { n: s.reserved_quantity })}</p>}
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={s.stock_status} />
                    </td>
                    <td className={`px-5 py-3 font-mono text-xs nums ${s.is_expired ? "font-medium text-danger" : expiring ? "font-medium text-amber-ink" : "text-muted"}`}>
                      {dateFmt.format(new Date(s.expiry_date))}
                      {s.is_expired ? <span className="ms-1.5">· {t("dash.expired")}</span> : expiring && <span className="ms-1.5">· {t("dash.days", { n: days })}</span>}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs nums text-muted">{s.price_dzd === null ? "–" : fmtPrice(s.price_dzd)}</td>
                    <td className="px-5 py-3 font-mono text-xs text-muted">{nowMs === null ? "–" : agoText(t, minutesSince(s.updated_at, nowMs))}</td>
                    <td className="px-5 py-3 text-end">
                      {confirming === s.id ? (
                        <span className="inline-flex items-center gap-2 text-xs" onKeyDown={(e) => e.key === "Escape" && keep(s.id)}>
                          <span className="text-muted">{t("dash.deleteConfirm")}</span>
                          <button type="button" onClick={() => void remove(s)} disabled={rowBusy} className="h-8 rounded-lg bg-danger px-2.5 font-medium text-white disabled:opacity-50">
                            {t("dash.deleteYes")}
                          </button>
                          {/* Focus lands on the safe answer, so a stray Enter doesn't delete. */}
                          <button type="button" autoFocus onClick={() => keep(s.id)} className="h-8 rounded-lg px-2 font-medium text-muted hover:text-ink">
                            {t("common.cancel")}
                          </button>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          {/* Low or out: send the patient to a colleague who has it. */}
                          {s.stock_status !== "in_stock" && <ReferDialog from={pharmacy} medicine={{ id: s.medicine_id, commercial_name: s.medicine_name, strength: s.strength }} />}
                          <button type="button" id={`delete-${s.id}`} onClick={() => setConfirming(s.id)} disabled={rowBusy} aria-label={t("dash.stopListing", { name })} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-danger-soft hover:text-danger disabled:opacity-30">
                            <Trash2 className="size-4" />
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function Tile({ label, value, tone, active, onClick }: { label: string; value: number | null; tone?: "amber" | "danger"; active: boolean; onClick: () => void }) {
  const color = !value ? "text-ink" : tone === "amber" ? "text-amber-ink" : tone === "danger" ? "text-danger" : "text-ink";
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-xl bg-surface p-4 text-start ring-1 transition-shadow duration-150 ${active ? "ring-2 ring-ink" : "ring-line hover:ring-ink/30"}`}
    >
      <p className="text-xs text-muted">{label}</p>
      <p className={`mt-2 font-mono text-3xl font-medium nums ${color}`}>{value ?? "–"}</p>
    </button>
  );
}
