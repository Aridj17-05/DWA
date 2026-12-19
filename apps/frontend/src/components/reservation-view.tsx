"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { Check, Clock, Loader2, MapPin, Phone, ShieldCheck, Star, Store, X } from "lucide-react";
import {
  apiErrorKey,
  cancelReservation,
  getPayment,
  getReservation,
  getReservationRating,
  rateReservation,
  startCheckout,
  type Payment,
  type ReservationDetails,
  type ReservationStatus,
} from "@/lib/api";
import { DEPOSIT_DZD } from "@/lib/constants";
import { errorText } from "@/lib/error-text";
import { fmtPrice, medName, strengthText } from "@/lib/format";
import { rememberDeposit, useGuest } from "@/lib/guest";
import type { MessageKey } from "@/lib/i18n";
import { useT } from "@/lib/locale";
import { localPhone, normalizePhone, validPhone } from "@/lib/phone";
import { useApi, usePolled } from "@/lib/use-api";
import { ErrorPanel, Skeleton } from "./states";

const isOpenReservation = (r: ReservationDetails) => r.status === "pending_payment" || r.status === "confirmed_held" || r.status === "ready_for_pickup";

/** How often the page asks the server again while the reservation is open, and while a deposit is being confirmed. */
const POLL_RESERVATION_MS = 10_000;
const POLL_PAYMENT_MS = 3_000;

const STEPS: { key: ReservationStatus; label: MessageKey }[] = [
  { key: "pending_payment", label: "rv.step.sent" },
  { key: "confirmed_held", label: "rv.step.confirmed" },
  { key: "ready_for_pickup", label: "rv.step.ready" },
  { key: "completed", label: "rv.step.collected" },
];

export const STATUS_KEY: Record<ReservationStatus, MessageKey> = {
  pending_payment: "rv.st.pending",
  confirmed_held: "rv.st.confirmed",
  ready_for_pickup: "rv.st.ready",
  completed: "rv.st.completed",
  expired: "rv.st.expired",
  cancelled: "rv.st.cancelled",
};

export function ReservationView({ id, checkout }: { id: string; checkout: "returned" | "cancelled" | null }) {
  const { t, intl } = useT();
  const time = new Intl.DateTimeFormat(intl, { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Algiers" });
  const guest = useGuest();
  const depositId = guest.deposits[id] ?? null;

  // The deposit, looked up by the payment id this device was given when it started the checkout.
  const loadPayment = useCallback((signal: AbortSignal) => getPayment(depositId!, signal), [depositId]);
  const paymentState = usePolled(depositId ? loadPayment : null, POLL_PAYMENT_MS, (p) => p.status === "pending");
  const payment: Payment | null = depositId && paymentState.status === "ready" ? paymentState.data : null;
  const waitingForBank = payment?.status === "pending";

  const loadReservation = useCallback((signal: AbortSignal) => getReservation(id, signal), [id]);
  // Poll faster while the bank is confirming, so "Confirmed" shows as soon as the server has it.
  const reservation = usePolled(loadReservation, waitingForBank ? POLL_PAYMENT_MS : POLL_RESERVATION_MS, isOpenReservation);

  const [paying, setPaying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typedPhone, setTypedPhone] = useState("");
  const [askPhone, setAskPhone] = useState(false);

  // The phone this reservation was made with: the one this device remembers, or the one typed here.
  const phone = validPhone(typedPhone) ? normalizePhone(typedPhone) : guest.phone;
  const needPhoneField = askPhone || !guest.phone;

  if (reservation.status === "loading") {
    return (
      <section className="mx-auto max-w-4xl px-4 pt-32 pb-24 sm:px-6">
        <Skeleton variant="card" count={2} />
      </section>
    );
  }
  if (reservation.status === "error") {
    if (apiErrorKey(reservation.error) === "not_found") {
      return (
        <section className="mx-auto max-w-xl px-4 py-32 text-center sm:px-6">
          <h1 className="font-display text-3xl font-semibold tracking-tight">{t("rv.notFound")}</h1>
          <p className="mt-2 text-muted">{t("rv.notFoundHelp")}</p>
          <Link href="/search" className="mt-6 inline-flex h-10 items-center rounded-xl bg-green px-4 text-sm font-medium text-white hover:bg-green-700">
            {t("rv.searchCta")}
          </Link>
        </section>
      );
    }
    return (
      <section className="mx-auto max-w-xl px-4 py-32 sm:px-6">
        <ErrorPanel error={reservation.error} onRetry={reservation.reload} />
      </section>
    );
  }

  const r: ReservationDetails = reservation.data;
  const stepIndex = STEPS.findIndex((s) => s.key === r.status);
  const ended = r.status === "cancelled" || r.status === "expired";
  const open = !ended && r.status !== "completed";
  const depositPaid = payment?.status === "paid" ? Number(payment.amount_dzd) : 0;
  const unit = r.price_dzd === null ? null : Number(r.price_dzd);
  const total = unit === null ? null : unit * r.quantity - depositPaid;

  const needPhone = () => {
    setAskPhone(true);
    setError(t(typedPhone || guest.phone ? "rv.phoneWrong" : "rv.phoneNeeded"));
  };

  const pay = async () => {
    if (!phone) return needPhone();
    setPaying(true);
    setError(null);
    try {
      const result = await startCheckout(r.id, phone);
      rememberDeposit(r.id, result.payment_id);
      window.location.assign(result.checkout_url);
    } catch (err) {
      setPaying(false);
      const code = apiErrorKey(err);
      if (code === "not_found") return needPhone();
      if (code === "already_paid") return reservation.reload();
      setError(code === "not_payable" ? t("rv.notPayable") : code === "network_error" ? errorText(t, err) : t("rv.payError"));
    }
  };

  const cancel = async () => {
    if (!phone) return needPhone();
    setCancelling(true);
    setError(null);
    try {
      await cancelReservation(r.id, phone);
      reservation.reload();
    } catch (err) {
      if (apiErrorKey(err) === "not_found") needPhone();
      else setError(errorText(t, err));
    } finally {
      setCancelling(false);
    }
  };

  return (
    <>
      <section className="dusk-band">
        <div className="mx-auto max-w-4xl px-4 pt-28 pb-10 sm:px-6">
          <p className="text-sm text-dusk-muted">{t("rv.code")}</p>
          <p dir="ltr" className="mt-1 text-start font-mono text-5xl font-semibold tracking-[0.2em] text-dusk-mint sm:text-6xl">{r.pickup_code ?? "––––––"}</p>
          <p className="mt-3 text-dusk-muted">{t("rv.giveCode", { name: r.pharmacy_name })}</p>
          <p className="mt-1 text-xs text-dusk-muted">{t("rv.keepLink")}</p>
        </div>
      </section>

      <div className="mx-auto grid max-w-4xl gap-6 px-4 pt-8 pb-24 sm:px-6 md:grid-cols-[1.2fr_1fr]">
        <div className="surface rounded-card p-6">
          <div className="flex items-center justify-between gap-3">
            <h1 className="font-display text-xl font-semibold">{t(STATUS_KEY[r.status])}</h1>
            {open && r.hold_expires_at && (
              <span className="flex items-center gap-1.5 font-mono text-xs text-muted">
                <Clock className="size-3.5" aria-hidden /> {t("rv.heldUntil", { time: time.format(Date.parse(r.hold_expires_at)) })}
              </span>
            )}
          </div>

          {!ended && (
            <ol className="mt-6 space-y-5">
              {STEPS.map((s, i) => {
                const done = i < stepIndex || (i === stepIndex && r.status === "completed");
                const current = i === stepIndex && r.status !== "completed";
                return (
                  <li key={s.key} className="flex items-center gap-3">
                    <span
                      className={`grid size-7 shrink-0 place-items-center rounded-full ring-1 transition-colors duration-300 ${
                        done ? "bg-green text-white ring-green" : current ? "bg-green-soft text-green ring-green" : "bg-paper text-muted ring-line"
                      }`}
                    >
                      {done ? <Check className="size-4" aria-hidden /> : current ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <span className="text-xs">{i + 1}</span>}
                    </span>
                    <span className={`text-sm ${done || current ? "font-medium text-ink" : "text-muted"}`}>{t(s.label)}</span>
                  </li>
                );
              })}
            </ol>
          )}

          {r.status === "completed" && <RateBox reservationId={r.id} pharmacyName={r.pharmacy_name} phone={phone} />}

          {open && needPhoneField && (
            <label className="mt-6 block">
              <span className="text-sm font-medium">{t("rv.phoneLabel")}</span>
              <input
                type="tel"
                autoComplete="tel"
                dir="ltr"
                value={typedPhone}
                onChange={(e) => setTypedPhone(e.target.value)}
                placeholder={localPhone(guest.phone) || t("common.phonePh")}
                className="mt-1.5 h-11 w-full rounded-xl bg-paper px-3 font-mono ring-1 ring-line outline-none placeholder:text-muted/70 focus:ring-2 focus:ring-green"
              />
            </label>
          )}

          {open && (
            <button type="button" onClick={cancel} disabled={cancelling} className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-danger disabled:opacity-60">
              {cancelling ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <X className="size-4" aria-hidden />} {t("rv.cancel")}
            </button>
          )}
          {error && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {error}
            </p>
          )}
        </div>

        <div className="space-y-4">
          <div className="surface rounded-card p-5 text-sm">
            <p className="font-semibold">
              {r.quantity} × {medName({ commercial_name: r.medicine_name })} <span className="font-mono text-xs text-muted">{strengthText(r.medicine_strength)}</span>
            </p>
            <dl className="mt-4 space-y-2.5">
              <Row icon={<Store className="size-4" />} label={r.pharmacy_name} />
              <Row icon={<MapPin className="size-4" />} label={r.pharmacy_address} />
              {r.pharmacy_phone && (
                <Row
                  icon={<Phone className="size-4" />}
                  label={
                    <a href={`tel:${r.pharmacy_phone.replace(/\s/g, "")}`} dir="ltr" className="font-mono underline decoration-line underline-offset-4 hover:decoration-green">
                      {r.pharmacy_phone}
                    </a>
                  }
                />
              )}
            </dl>
            {total !== null && (
              <div className="mt-4 flex items-baseline justify-between border-t border-line pt-4">
                <span className="text-muted">{t("rv.toPay")}</span>
                <span className="font-mono text-lg font-medium nums">{fmtPrice(total)}</span>
              </div>
            )}
          </div>

          <div className="surface rounded-card p-5 text-sm">
            <p className="flex items-center gap-2 font-semibold">
              <ShieldCheck className="size-4 text-green" aria-hidden /> {t("rv.deposit")}
            </p>
            {r.hold_duration_hours === 2 ? (
              <p className="mt-2 text-muted">{t("rv.noDeposit")}</p>
            ) : payment?.status === "paid" ? (
              <>
                <p className="mt-2 text-green">{t("rv.paid", { price: fmtPrice(Number(payment.amount_dzd)) })}</p>
                {!payment.webhook_verified && <p className="mt-1 text-xs text-muted">{t("rv.unverified")}</p>}
              </>
            ) : payment?.status === "refunded" ? (
              <p className="mt-2 text-muted">{t("rv.refunded")}</p>
            ) : !open ? (
              <p className="mt-2 text-muted">{t("rv.depositClosed")}</p>
            ) : (
              <>
                <p className="mt-2 text-muted">
                  {waitingForBank || (checkout === "returned" && !payment)
                    ? t("rv.confirming")
                    : `${payment?.status === "failed" || checkout === "cancelled" ? `${t("rv.failed")} ` : ""}${t("rv.depositHelp", { price: fmtPrice(DEPOSIT_DZD) })}`}
                </p>
                <button
                  type="button"
                  disabled={paying}
                  onClick={pay}
                  className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-ink px-4 font-medium text-paper hover:bg-ink/90 disabled:opacity-60"
                >
                  {paying && <Loader2 className="size-4 animate-spin" aria-hidden />}
                  {t("rv.pay", { price: fmtPrice(DEPOSIT_DZD) })}
                </button>
              </>
            )}
          </div>

          <Link href="/me" className="block text-center text-sm font-medium text-green underline underline-offset-4">
            {t("rv.all")}
          </Link>
        </div>
      </div>
    </>
  );
}

/* Once, after pickup (POST /reservations/:id/rating). The phone proves the rating is the patient's own. */
function RateBox({ reservationId, pharmacyName, phone }: { reservationId: string; pharmacyName: string; phone: string | null }) {
  const { t } = useT();
  const [stars, setStars] = useState<number>(0);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [given, setGiven] = useState<number | null>(null);

  // A rating given earlier (GET answers not_found while there is none).
  const loadRating = useCallback((signal: AbortSignal) => getReservationRating(reservationId, phone!, signal).then((x) => x.rating, (e: unknown) => (apiErrorKey(e) === "not_found" ? null : Promise.reject(e))), [reservationId, phone]);
  const earlier = useApi(phone ? loadRating : null);
  const rated = given ?? (earlier.status === "ready" ? earlier.data : null);

  if (earlier.status === "loading") return null;
  if (rated) {
    return (
      <div className="mt-6 rounded-xl bg-paper p-4">
        <p className="text-sm font-medium">{t("rv.rateThanks")}</p>
        <p className="mt-2 flex gap-1" aria-label={t("rv.stars", { n: rated })}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} className={`size-5 ${n <= rated ? "fill-amber text-amber" : "text-line"}`} aria-hidden />
          ))}
        </p>
      </div>
    );
  }
  if (!phone) return null;
  return (
    <form
      className="mt-6 rounded-xl bg-paper p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!stars) return setError(t("rv.pickStars"));
        setBusy(true);
        setError(null);
        try {
          await rateReservation(reservationId, { phone, rating: stars, comment: comment.trim() || undefined });
          setGiven(stars);
        } catch (err) {
          if (apiErrorKey(err) === "already_rated") earlier.reload();
          else setError(errorText(t, err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="text-sm font-medium">{t("rv.rateQ", { name: pharmacyName })}</p>
      <div className="mt-2 flex gap-1" role="radiogroup" aria-label={t("rv.rateLabel")}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={stars === n}
            aria-label={t("rv.stars", { n })}
            onClick={() => setStars(n)}
            className="grid size-9 place-items-center rounded-lg transition-transform duration-150 hover:scale-110 active:scale-95"
          >
            <Star className={`size-6 ${n <= stars ? "fill-amber text-amber" : "text-line"}`} aria-hidden />
          </button>
        ))}
      </div>
      <label className="mt-3 block">
        <span className="sr-only">{t("rv.comment")}</span>
        <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} maxLength={500} placeholder={t("rv.comment")} className="w-full rounded-xl bg-surface px-3 py-2 text-sm ring-1 ring-line outline-none placeholder:text-muted/70 focus:ring-2 focus:ring-green" />
      </label>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className="mt-2 h-9 rounded-lg bg-green px-3 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-60">
        {t("rv.rateSend")}
      </button>
    </form>
  );
}

function Row({ icon, label }: { icon: React.ReactNode; label: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 text-muted">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="text-ink">{label}</span>
    </div>
  );
}
