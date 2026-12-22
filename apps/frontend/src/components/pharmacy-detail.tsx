"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useState } from "react";
import { ArrowLeft, Clock, MapPin, Phone, Search, Star } from "lucide-react";
import {
  apiErrorKey,
  getPharmacy,
  getPharmacyRatings,
  searchMedicines,
  type PublicPharmacy,
  type SearchResultItem,
} from "@/lib/api";
import { dciText, fmtPriceRange, hoursToday, medName, strengthText } from "@/lib/format";
import { isOpenAt } from "@/lib/hours";
import { useT } from "@/lib/locale";
import { useApi, useDebounced } from "@/lib/use-api";
import { useNow } from "@/lib/use-now";
import { ChifaBadge, RatingBadge } from "./pharmacy-meta";
import { reservableOf } from "./result-row";
import { ReserveDialog } from "./reserve-dialog";
import { SendPrescription } from "./send-prescription";
import { OpenBadge, StatusBadge } from "./status";
import { EmptyState, ErrorPanel, Skeleton } from "./states";

const PharmacyMap = dynamic(() => import("./pharmacy-map"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-paper-2" />,
});

export function PharmacyDetail({ id }: { id: string }) {
  const { t, intl } = useT();
  const now = useNow();
  const nowMs = now?.getTime() ?? null;
  const load = useCallback((signal: AbortSignal) => getPharmacy(id, signal), [id]);
  const state = useApi(load);

  if (state.status === "loading" || state.status === "idle") {
    return (
      <section className="mx-auto max-w-6xl px-4 pt-32 pb-24 sm:px-6">
        <Skeleton variant="card" count={3} />
      </section>
    );
  }
  if (state.status === "error") {
    if (apiErrorKey(state.error) === "not_found") {
      return (
        <section className="mx-auto max-w-xl px-4 py-32 text-center sm:px-6">
          <h1 className="font-display text-3xl font-semibold tracking-tight">{t("ph.notFound")}</h1>
          <Link href="/search" className="mt-6 inline-flex h-10 items-center rounded-xl bg-green px-4 text-sm font-medium text-white hover:bg-green-700">
            {t("rv.searchCta")}
          </Link>
        </section>
      );
    }
    return (
      <section className="mx-auto max-w-xl px-4 py-32 sm:px-6">
        <ErrorPanel error={state.error} onRetry={state.reload} />
      </section>
    );
  }

  const p = state.data;
  const open = nowMs === null ? null : isOpenAt(p.opening_hours, nowMs);
  const shift = p.next_shift;
  const onDutyNow = p.is_on_duty_now && shift !== null;
  const time = new Intl.DateTimeFormat(intl, { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Algiers" });
  const day = new Intl.DateTimeFormat(intl, { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Algiers" });

  return (
    <>
      <section className="dusk-band">
        <div className="mx-auto max-w-6xl px-4 pt-28 pb-10 sm:px-6">
          <Link href="/search" className="inline-flex items-center gap-1.5 text-sm text-dusk-muted hover:text-dusk-ink">
            <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden /> {t("ph.back")}
          </Link>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">{p.name}</h1>
            <OpenBadge open={open} onDuty={p.is_on_duty_now} night />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <RatingBadge avg={p.rating_avg} count={p.rating_count} night />
          </div>
          <div className="mt-6">
            <SendPrescription wilaya={p.wilaya} />
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 pt-8 pb-24 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
          <dl className="grid content-start gap-4 sm:grid-cols-3 lg:grid-cols-1">
            <Fact icon={<MapPin className="size-4" />} label={t("ph.address")} value={`${p.address}, ${p.commune}, ${p.wilaya}`} />
            <Fact
              icon={<Clock className="size-4" />}
              label={t("ph.hours")}
              value={
                nowMs === null ? (
                  "–"
                ) : (
                  <>
                    {onDutyNow
                      ? t("ph.onDutyShift", { hours: hoursToday(t, p.opening_hours, nowMs), from: time.format(Date.parse(shift.starts_at)), to: time.format(Date.parse(shift.ends_at)) })
                      : hoursToday(t, p.opening_hours, nowMs)}
                    {!p.is_on_duty_now && shift && <span className="mt-1 block text-muted">{t("ph.nextShift", { when: `${day.format(Date.parse(shift.starts_at))}, ${time.format(Date.parse(shift.starts_at))} – ${time.format(Date.parse(shift.ends_at))}` })}</span>}
                  </>
                )
              }
            />
            {p.phone && (
              <Fact
                icon={<Phone className="size-4" />}
                label={t("ph.phone")}
                value={
                  <a href={`tel:${p.phone.replace(/\s/g, "")}`} dir="ltr" className="font-mono text-sm underline decoration-line underline-offset-4 hover:decoration-green">
                    {p.phone}
                  </a>
                }
              />
            )}
          </dl>
          <div className="h-56 overflow-hidden rounded-card bg-paper-2 ring-1 ring-line lg:h-full lg:min-h-64">
            {p.location ? (
              <PharmacyMap origin={p.location} points={[{ id: p.id, name: p.name, lat: p.location.lat, lng: p.location.lng, status: "in", onDuty: p.is_on_duty_now }]} highlighted={p.id} />
            ) : (
              <p className="grid h-full place-items-center p-6 text-center text-sm text-muted">{t("ph.noLocation")}</p>
            )}
          </div>
        </div>

        <StockLookup pharmacy={p} />
        <Reviews pharmacyId={p.id} />
      </div>
    </>
  );
}

/*
 * The API has no public "everything this pharmacy has" list (GET /pharmacies/:id/stock
 * is for its owner). What a patient can ask is GET /search: it returns, for a
 * medicine name, one line per pharmacy. So this box searches by name, inside
 * this pharmacy's commune, and keeps the lines that belong to this pharmacy.
 */
function StockLookup({ pharmacy }: { pharmacy: PublicPharmacy }) {
  const { t } = useT();
  const [q, setQ] = useState("");
  const term = useDebounced(q.trim(), 350);
  const { id, wilaya, commune } = pharmacy;
  const load = useCallback(
    (signal: AbortSignal) => searchMedicines({ q: term, wilaya, commune, allow_equivalents: false, limit: 100, log: false }, signal),
    [term, wilaya, commune],
  );
  const state = useApi(term.length >= 2 ? load : null);
  const lines: SearchResultItem[] = state.status === "ready" ? state.data.results.filter((r) => r.pharmacy_id === id).sort((a, b) => a.commercial_name.localeCompare(b.commercial_name)) : [];

  return (
    <section className="mt-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight">{t("ph.lookupTitle")}</h2>
          <p className="mt-1 text-sm text-muted">{t("ph.lookupHelp")}</p>
        </div>
        <label className="surface flex h-10 w-full items-center gap-2 rounded-xl px-3 sm:w-72">
          <Search className="size-4 text-muted" aria-hidden />
          <span className="sr-only">{t("ph.filterLabel")}</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={200} placeholder={t("ph.filter")} className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted" />
        </label>
      </div>

      {term.length >= 2 && (
        <div className="surface relative mt-5 overflow-x-auto rounded-card">
          {state.status === "loading" ? (
            <Skeleton variant="row" count={3} />
          ) : state.status === "error" ? (
            <ErrorPanel error={state.error} onRetry={state.reload} />
          ) : lines.length === 0 ? (
            <EmptyState icon={<Search className="size-5" />} title={t("ph.noLine", { q: term })} description={t("ph.lookupEmpty")} />
          ) : (
            <table className="w-full min-w-[560px] text-start text-sm">
              <thead className="text-xs text-muted">
                <tr className="border-b border-line">
                  <th className="px-5 py-3 text-start font-medium">{t("ph.colMedicine")}</th>
                  <th className="px-5 py-3 text-start font-medium">{t("ph.colDci")}</th>
                  <th className="px-5 py-3 text-start font-medium">{t("ph.colPrice")}</th>
                  <th className="px-5 py-3 text-start font-medium">{t("ph.colAvail")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {lines.map((r) => (
                  <tr key={r.medicine_id}>
                    <td className="px-5 py-3.5">
                      <span className="font-medium">{medName(r)}</span> <span className="font-mono text-xs text-muted">{strengthText(r.strength)}</span>
                      {r.chifa_reimbursable && <span className="ms-2 align-middle"><ChifaBadge /></span>}
                    </td>
                    <td className="px-5 py-3.5 text-muted">{dciText(r)}</td>
                    <td className="px-5 py-3.5 font-mono nums">{fmtPriceRange(r.min_price_dzd, r.max_price_dzd) || "–"}</td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <StatusBadge status={r.stock_status} qty={r.total_available} />
                        <span className="ms-auto">
                          <ReserveDialog
                            pharmacy={pharmacy}
                            medicine={{ id: r.medicine_id, commercial_name: r.commercial_name, strength: r.strength, is_prescription_only: r.is_prescription_only }}
                            available={reservableOf(r)}
                            priceDzd={r.min_price_dzd}
                            compact
                          />
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}

/* The 20 latest reviews that have a comment (GET /pharmacies/:id/ratings); the first 5 are shown. A failure just hides the block. */
function Reviews({ pharmacyId }: { pharmacyId: string }) {
  const { t, intl } = useT();
  const load = useCallback((signal: AbortSignal) => getPharmacyRatings(pharmacyId, signal), [pharmacyId]);
  const state = useApi(load);
  const date = new Intl.DateTimeFormat(intl, { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Algiers" });
  if (state.status !== "ready") return null;
  const reviews = state.data.reviews.slice(0, 5);
  if (!reviews.length) return null;
  return (
    <section className="mt-16">
      <h2 className="font-display text-2xl font-semibold tracking-tight">{t("ph.reviews")}</h2>
      <ul className="mt-5 grid gap-3 sm:grid-cols-2">
        {reviews.map((r) => (
          <li key={`${r.created_at}:${r.rating}:${r.comment}`} className="surface rounded-card p-4 text-sm">
            <p className="flex items-center gap-0.5" aria-label={t("rv.stars", { n: r.rating })}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} className={`size-4 ${n <= r.rating ? "fill-amber text-amber" : "text-line"}`} aria-hidden />
              ))}
              <span className="ms-2 font-mono text-xs text-muted">{date.format(Date.parse(r.created_at))}</span>
            </p>
            <p className="mt-2 whitespace-pre-line break-words">{r.comment}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Fact({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-surface p-4 ring-1 ring-line">
      <dt className="flex items-center gap-2 text-xs font-medium text-muted">
        {icon}
        {label}
      </dt>
      <dd className="mt-2 text-sm">{value}</dd>
    </div>
  );
}
