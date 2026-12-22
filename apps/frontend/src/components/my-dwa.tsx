"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { Bell, ChevronRight, Trash2 } from "lucide-react";
import {
  API_URL,
  ApiError,
  apiErrorKey,
  closePrescription,
  getPrescription,
  getReservation,
  stopAlert,
  type Availability,
  type PrescriptionForPatient,
  type ReservationDetails,
} from "@/lib/api";
import { forgetAlertLabel, useAlertLabels } from "@/lib/alert-labels";
import { errorText } from "@/lib/error-text";
import { medLabel, medName } from "@/lib/format";
import { forget, phoneFor, useGuest } from "@/lib/guest";
import type { MessageKey } from "@/lib/i18n";
import { useT } from "@/lib/locale";
import { refreshAlerts, useMyAlerts } from "@/lib/my-alerts";
import { useApi } from "@/lib/use-api";
import { EmptyState, ErrorPanel, Skeleton } from "./states";
import { Reminders } from "./reminders";
import { STATUS_KEY } from "./reservation-view";
import { SendPrescription } from "./send-prescription";

const AVAIL: Record<Availability, { label: MessageKey; cls: string }> = {
  available: { label: "avail.available", cls: "bg-green-soft text-green" },
  partial: { label: "avail.partial", cls: "bg-amber-soft text-amber-ink" },
  unavailable: { label: "avail.unavailable", cls: "bg-danger-soft text-danger" },
};

/** Most items read back per list: guest history keeps newest first. */
const MAX_ITEMS = 30;

/**
 * Reads each id of guest history from the API (the API has no "list mine"
 * route). An id it no longer knows is dropped from this device's history; if
 * every read failed for another reason, the error is thrown so the list shows
 * a retry. Newest first.
 */
async function readAll<T extends { created_at: string }>(ids: string[], kind: "reservation_ids" | "prescription_ids", read: (id: string) => Promise<T>): Promise<T[]> {
  const settled = await Promise.allSettled(ids.slice(0, MAX_ITEMS).map(read));
  const items: T[] = [];
  let firstError: unknown;
  settled.forEach((r, i) => {
    if (r.status === "fulfilled") items.push(r.value);
    else if (apiErrorKey(r.reason) === "not_found") forget(kind, ids[i]);
    else firstError ??= r.reason;
  });
  if (!items.length && firstError) throw firstError;
  return items.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/*
 * The guest's own space. There is no account: this page lists what was made on
 * this device (the ids are kept locally) and reads each one back from the API.
 */
export function MyDwa() {
  const { t, intl } = useT();
  const when = new Intl.DateTimeFormat(intl, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Algiers" });
  const guest = useGuest();
  const { alerts: allAlerts, status: alertsStatus, error: alertsError, reload: reloadAlerts } = useMyAlerts();
  const labels = useAlertLabels();
  const alerts = allAlerts.filter((a) => a.alert_type === "back_in_stock" && a.is_active);

  const reservationKey = guest.reservation_ids.join(",");
  const loadReservations = useCallback(() => readAll<ReservationDetails>(reservationKey ? reservationKey.split(",") : [], "reservation_ids", (id) => getReservation(id)), [reservationKey]);
  const reservations = useApi(loadReservations);

  const prescriptionKey = guest.prescription_ids.map((id) => `${id}:${phoneFor(guest, id) ?? ""}`).join(",");
  const loadPrescriptions = useCallback(
    () =>
      readAll<PrescriptionForPatient>(guest.prescription_ids, "prescription_ids", (id) => {
        const phone = phoneFor(guest, id);
        // Without the phone it was made with, the API would answer not_found anyway.
        return phone ? getPrescription(id, phone) : Promise.reject(new ApiError(404, "not_found"));
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prescriptionKey],
  );
  const prescriptions = useApi(loadPrescriptions);

  return (
    <>
      <section className="dusk-band">
        <div className="mx-auto max-w-4xl px-4 pt-28 pb-10 sm:px-6">
          <h1 className="font-display text-4xl font-semibold tracking-tight">{t("my.title")}</h1>
          <p className="mt-2 text-dusk-muted">{t("my.lede")}</p>
        </div>
      </section>

      <div className="mx-auto max-w-4xl space-y-12 px-4 pt-8 pb-24 sm:px-6">
        <section>
          <h2 className="mb-4 font-display text-2xl font-semibold tracking-tight">{t("my.reservations")}</h2>
          {guest.reservation_ids.length === 0 ? (
            <div className="rounded-card border border-dashed border-line px-6 py-12 text-center">
              <p className="font-semibold">{t("my.none")}</p>
              <p className="mt-1 text-sm text-muted">{t("my.noneHelp")}</p>
              <Link href="/search" className="mt-4 inline-flex h-10 items-center rounded-xl bg-green px-4 text-sm font-medium text-white hover:bg-green-700">
                {t("rv.searchCta")}
              </Link>
            </div>
          ) : reservations.status === "loading" || reservations.status === "idle" ? (
            <Skeleton variant="list" count={Math.min(3, guest.reservation_ids.length)} />
          ) : reservations.status === "error" ? (
            <ErrorPanel error={reservations.error} onRetry={reservations.reload} />
          ) : reservations.data.length === 0 ? (
            <EmptyState icon={<Bell className="size-5" />} title={t("my.none")} description={t("my.noneHelp")} />
          ) : (
            <ul className="surface divide-y divide-line/70 rounded-card p-1.5">
              {reservations.data.map((r) => (
                <li key={r.id}>
                  <Link href={`/reservation/${r.id}`} className="group flex items-center gap-4 rounded-xl px-4 py-4 hover:bg-paper">
                    <span dir="ltr" className="font-mono text-sm font-semibold tracking-widest text-green">{r.pickup_code}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {r.quantity} × {medLabel({ commercial_name: r.medicine_name, strength: r.medicine_strength })}
                      </span>
                      <span className="block truncate text-sm text-muted">
                        {r.pharmacy_name} · {when.format(Date.parse(r.created_at))}
                      </span>
                    </span>
                    <span className="hidden text-sm text-muted sm:block">{t(STATUS_KEY[r.status])}</span>
                    <ChevronRight className="size-4 text-muted transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section id="prescriptions" className="scroll-mt-28">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <h2 className="font-display text-2xl font-semibold tracking-tight">{t("my.rxSent")}</h2>
            <span className="ms-auto">
              <SendPrescription tone="day" />
            </span>
          </div>
          {guest.prescription_ids.length === 0 ? (
            <p className="text-sm text-muted">{t("my.rxNone")}</p>
          ) : prescriptions.status === "loading" || prescriptions.status === "idle" ? (
            <Skeleton variant="card" count={Math.min(2, guest.prescription_ids.length)} />
          ) : prescriptions.status === "error" ? (
            <ErrorPanel error={prescriptions.error} onRetry={prescriptions.reload} />
          ) : prescriptions.data.length === 0 ? (
            <p className="text-sm text-muted">{t("my.rxNone")}</p>
          ) : (
            <ul className="space-y-3">
              {prescriptions.data.map((rx) => (
                <PrescriptionCard key={rx.id} rx={rx} phone={phoneFor(guest, rx.id)} when={when} onChanged={prescriptions.reload} />
              ))}
            </ul>
          )}
        </section>

        <div id="treatments" className="scroll-mt-28">
          <Reminders />
        </div>

        <section>
          <h2 className="flex items-center gap-2 font-display text-2xl font-semibold tracking-tight">
            <Bell className="size-5" aria-hidden /> {t("my.alerts")}
          </h2>
          {alertsStatus === "loading" && alerts.length === 0 ? (
            <div className="mt-4">
              <Skeleton variant="list" count={Math.min(2, guest.alert_ids.length)} />
            </div>
          ) : alertsStatus === "error" && alerts.length === 0 ? (
            <ErrorPanel error={alertsError} onRetry={reloadAlerts} />
          ) : alerts.length === 0 ? (
            <p className="mt-3 text-sm text-muted">{t("my.alertsNone")}</p>
          ) : (
            <ul className="surface mt-4 divide-y divide-line/70 rounded-card p-1.5">
              {alerts.map((a) => {
                const label = labels[a.id] ?? { name: "–", strength: null };
                const m = { commercial_name: label.name, strength: label.strength };
                const phone = phoneFor(guest, a.id);
                return (
                  <li key={a.id} className="flex items-center gap-4 px-4 py-3.5">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{medLabel(m)}</span>
                      {phone && <span className="block font-mono text-xs text-muted">{t("my.textTo", { phone })}</span>}
                    </span>
                    <Link href={`/search?q=${encodeURIComponent(medName(m))}`} className="text-sm font-medium text-green underline underline-offset-4">
                      {t("my.checkNow")}
                    </Link>
                    <button
                      type="button"
                      disabled={!phone}
                      onClick={() =>
                        void stopAlert(a.id, phone!).then(() => {
                          forget("alert_ids", a.id);
                          forgetAlertLabel(a.id);
                          refreshAlerts();
                        })
                      }
                      aria-label={t("my.stopAlert", { name: medName(m) })}
                      className="grid size-9 place-items-center rounded-lg text-muted hover:bg-danger-soft hover:text-danger disabled:opacity-50"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

/** The photo link the API gives is signed and short-lived. With local storage it is a path on the API itself. */
const photoSrc = (url: string) => (url.startsWith("/") ? API_URL + url : url);

function PrescriptionCard({ rx, phone, when, onChanged }: { rx: PrescriptionForPatient; phone: string | null; when: Intl.DateTimeFormat; onChanged: () => void }) {
  const { t } = useT();
  const [error, setError] = useState<string | null>(null);
  return (
    <li className="surface flex gap-4 rounded-card p-3">
      {rx.image_url ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived API link
        <img src={photoSrc(rx.image_url)} alt={t("rxi.photo")} className="size-20 shrink-0 rounded-lg object-cover ring-1 ring-line" />
      ) : (
        <span className="size-20 shrink-0 rounded-lg bg-paper-2 ring-1 ring-line" aria-hidden />
      )}
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium">{t("my.rxTo", { wilaya: rx.wilaya ?? "–" })}</p>
        <p className="text-xs text-muted">
          {when.format(Date.parse(rx.created_at))}
          {rx.status === "closed" && <> · {t("my.rxClosed")}</>}
        </p>
        {rx.patient_notes && <p className="mt-1 text-muted">“{rx.patient_notes}”</p>}
        {rx.responses.length === 0 ? (
          <p className="mt-2 text-muted">{t("my.rxWaiting")}</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {rx.responses.map((r) => {
              const a = AVAIL[r.availability_status];
              const ref = r.referred_pharmacy;
              return (
                <li key={r.id} className="rounded-lg bg-paper px-3 py-2">
                  <span className="flex flex-wrap items-center gap-2">
                    <Link href={`/pharmacy/${r.pharmacy.id}`} className="font-medium hover:underline">
                      {r.pharmacy.name}
                    </Link>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${a.cls}`}>{t(a.label)}</span>
                  </span>
                  {r.response_notes && <span className="mt-1 block">{r.response_notes}</span>}
                  {ref && (
                    <span className="mt-1 block text-xs text-muted">
                      {t("my.rxReferred")}{" "}
                      <Link href={`/pharmacy/${ref.id}`} className="font-medium text-green underline underline-offset-4">
                        {ref.name}
                      </Link>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {rx.status !== "closed" && phone && (
          <button
            type="button"
            onClick={async () => {
              setError(null);
              try {
                await closePrescription(rx.id, phone);
                onChanged();
              } catch (err) {
                setError(errorText(t, err));
              }
            }}
            className="mt-2 text-xs font-medium text-muted underline underline-offset-4 hover:text-ink"
          >
            {t("my.rxClose")}
          </button>
        )}
        {error && (
          <p role="alert" className="mt-1 text-xs text-danger">
            {error}
          </p>
        )}
      </div>
    </li>
  );
}
