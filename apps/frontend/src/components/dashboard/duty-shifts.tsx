"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { MoonStar, Trash2, X } from "lucide-react";
import { addShift, apiErrorKey, getPharmacyShifts, isApiError, isAuthError, removeShift, type DutyShift, type ShiftType } from "@/lib/api";
import type { MessageKey } from "@/lib/i18n";
import { useT } from "@/lib/locale";
import { useNow } from "@/lib/use-now";
import { ErrorPanel, Skeleton } from "../states";

const TYPES: ShiftType[] = ["night", "weekend", "holiday"];
const TYPE_KEY: Record<ShiftType, MessageKey> = { night: "shift.night", weekend: "shift.weekend", holiday: "shift.holiday" };
const NOTES_MAX = 300;
/** Algeria is UTC+1 all year (no summer time): the offset sent with every shift time. */
const ALGIERS_OFFSET = "+01:00";

type Load = { status: "loading" } | { status: "error"; error: unknown } | { status: "ready"; shifts: DutyShift[] };

const algiersToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Algiers" }).format(new Date());

/** The calendar day after a YYYY-MM-DD date. */
function nextDay(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/*
 * The on-duty (garde) rota, from the server. The header badge shows the
 * shift running now or the next one; it opens a dialog to add or remove
 * shifts. A shift whose end time is not after its start (20:00 to 08:00)
 * ends the next morning.
 */
export function DutyShifts({ pharmacyId }: { pharmacyId: string }) {
  const { t, intl } = useT();
  const router = useRouter();
  const now = useNow();
  const time = new Intl.DateTimeFormat(intl, { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Algiers" });
  const [load, setLoad] = useState<Load>({ status: "loading" });
  // Bumped to read the rota again; a newer read aborts the older one.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getPharmacyShifts(pharmacyId, controller.signal).then(
      (shifts) => setLoad({ status: "ready", shifts }),
      (error: unknown) => {
        if (!controller.signal.aborted) setLoad({ status: "error", error });
      },
    );
    return () => controller.abort();
  }, [pharmacyId, version]);

  const reload = () => setVersion((n) => n + 1);
  const shifts = load.status === "ready" ? load.shifts : [];
  // The server sends shifts that are not over yet, soonest first.
  const next = shifts[0];
  const onNow = next !== undefined && now !== null && Date.parse(next.starts_at) <= now.getTime();
  const status = load.status !== "ready" ? "…" : next ? t("dash.dutyShift", { from: time.format(Date.parse(next.starts_at)), to: time.format(Date.parse(next.ends_at)) }) : t("dash.noDuty");

  return (
    <Dialog.Root>
      <Dialog.Trigger
        // Screen readers hear the status and what the button does.
        aria-label={`${status}. ${t("shift.manage")}`}
        className={`flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium ring-1 ${onNow ? "bg-night text-neon ring-night" : "bg-surface text-muted ring-line hover:text-ink"}`}
      >
        <MoonStar className="size-4" aria-hidden />
        {status}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="cmd-overlay fixed inset-0 z-50 bg-ink/30 backdrop-blur-[2px]" />
        <Dialog.Content className="cmd-panel surface fixed top-[8vh] left-1/2 z-50 max-h-[88vh] w-[min(520px,calc(100vw-2rem))] -translate-x-1/2 overflow-y-auto rounded-card p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="font-display text-xl font-semibold">{t("shift.title")}</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-muted">{t("shift.desc")}</Dialog.Description>
            </div>
            <Dialog.Close aria-label={t("common.close")} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-paper hover:text-ink">
              <X className="size-4" />
            </Dialog.Close>
          </div>

          {load.status === "loading" ? (
            <Skeleton variant="list" count={2} className="mt-5" />
          ) : load.status === "error" ? (
            <ErrorPanel
              error={load.error}
              onRetry={() => {
                setLoad({ status: "loading" });
                reload();
              }}
            />
          ) : (
            <ShiftList shifts={shifts} onChanged={reload} onSignedOut={() => router.replace("/login")} />
          )}
          <AddShiftForm pharmacyId={pharmacyId} onAdded={reload} onSignedOut={() => router.replace("/login")} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ShiftList({ shifts, onChanged, onSignedOut }: { shifts: DutyShift[]; onChanged: () => void; onSignedOut: () => void }) {
  const { t, intl } = useT();
  const when = new Intl.DateTimeFormat(intl, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Algiers" });
  const hour = new Intl.DateTimeFormat(intl, { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Algiers" });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const remove = async (s: DutyShift) => {
    if (busy) return;
    setBusy(s.id);
    setError(null);
    try {
      await removeShift(s.id);
      onChanged();
    } catch (e) {
      if (isAuthError(e)) return onSignedOut();
      const code = apiErrorKey(e);
      // Already gone (removed on another device): show the server's list.
      if (code === "not_found") return onChanged();
      setError(t(code === "forbidden" ? "common.forbidden" : code === "network_error" ? "common.networkError" : "common.genericError"));
    } finally {
      setBusy(null);
    }
  };

  if (shifts.length === 0) return <p className="mt-5 rounded-lg bg-paper p-4 text-sm text-muted">{t("shift.none")}</p>;
  return (
    <>
      <ul className="mt-5 divide-y divide-line/70">
        {shifts.map((s) => {
          const label = `${when.format(Date.parse(s.starts_at))} – ${hour.format(Date.parse(s.ends_at))}`;
          return (
            <li key={s.id} className="flex items-center gap-3 py-2.5 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{t(TYPE_KEY[s.shift_type])}</span>
                <span className="block font-mono text-xs text-muted">{label}</span>
                {s.notes && <span className="block text-xs text-muted">{s.notes}</span>}
              </span>
              <button
                type="button"
                onClick={() => void remove(s)}
                disabled={busy !== null}
                aria-label={t("shift.remove", { when: label })}
                className="grid size-8 place-items-center rounded-lg text-muted hover:bg-danger-soft hover:text-danger disabled:opacity-40"
              >
                <Trash2 className="size-3.5" />
              </button>
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </>
  );
}

const field = "mt-1.5 h-10 w-full rounded-xl bg-paper px-3 ring-1 ring-line outline-none focus:ring-2 focus:ring-green aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-danger";

function AddShiftForm({ pharmacyId, onAdded, onSignedOut }: { pharmacyId: string; onAdded: () => void; onSignedOut: () => void }) {
  const { t } = useT();
  const ids = useId();
  const today = algiersToday();
  const [start, setStart] = useState("20:00");
  const [end, setEnd] = useState("08:00");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ field: "date" | "end" | null; text: string } | null>(null);
  const overnight = end <= start;

  const submit = async (form: HTMLFormElement) => {
    if (pending) return;
    const d = new FormData(form);
    const date = String(d.get("date") ?? "");
    const notes = String(d.get("notes") ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError({ field: "date", text: t("shift.dateError") });
    setPending(true);
    setError(null);
    try {
      await addShift(pharmacyId, {
        duty_date: date,
        shift_type: String(d.get("type")) as ShiftType,
        starts_at: `${date}T${start}:00${ALGIERS_OFFSET}`,
        ends_at: `${overnight ? nextDay(date) : date}T${end}:00${ALGIERS_OFFSET}`,
        notes: notes || null,
      });
      form.reset();
      onAdded();
    } catch (e) {
      if (isAuthError(e)) return onSignedOut();
      const code = apiErrorKey(e);
      if (code === "unique_violation") setError({ field: "date", text: t("shift.duplicate") });
      else if (code === "validation_failed" && isApiError(e) && /ends_at/.test(e.message)) setError({ field: "end", text: t("shift.overError") });
      else setError({ field: null, text: t(code === "forbidden" ? "common.forbidden" : code === "network_error" ? "common.networkError" : "common.genericError") });
    } finally {
      setPending(false);
    }
  };

  const invalid = (f: "date" | "end") => (error?.field === f ? { "aria-invalid": true as const, "aria-describedby": `${ids}-error` } : {});

  return (
    <form
      noValidate
      aria-busy={pending}
      className="mt-6 grid gap-3 border-t border-line pt-5 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(e.currentTarget);
      }}
    >
      <label className="block text-sm">
        <span className="font-medium">{t("shift.date")}</span>
        <input name="date" type="date" min={today} defaultValue={today} className={`${field} font-mono`} {...invalid("date")} />
      </label>
      <label className="block text-sm">
        <span className="font-medium">{t("shift.type")}</span>
        <select name="type" defaultValue="night" className={field}>
          {TYPES.map((type) => (
            <option key={type} value={type}>
              {t(TYPE_KEY[type])}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        <span className="font-medium">{t("shift.start")}</span>
        <input type="time" value={start} onChange={(e) => setStart(e.target.value)} required className={`${field} font-mono`} />
      </label>
      <label className="block text-sm">
        <span className="font-medium">{t("shift.end")}</span>
        <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} required className={`${field} font-mono`} {...invalid("end")} />
      </label>
      {overnight && <p className="text-xs text-muted sm:col-span-2">{t("shift.nextDay")}</p>}
      <label className="block text-sm sm:col-span-2">
        <span className="font-medium">{t("shift.notes")}</span>
        <input name="notes" maxLength={NOTES_MAX} className={field} />
      </label>
      {error && (
        <p id={`${ids}-error`} role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger sm:col-span-2">
          {error.text}
        </p>
      )}
      <div className="flex justify-end sm:col-span-2">
        <button type="submit" disabled={pending || !start || !end} className="h-10 rounded-xl bg-green px-4 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-60">
          {pending ? t("shift.adding") : t("shift.add")}
        </button>
      </div>
    </form>
  );
}
