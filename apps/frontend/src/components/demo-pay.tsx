"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { CreditCard, FlaskConical, Loader2, Lock } from "lucide-react";
import { getPayment, settleDemoPayment } from "@/lib/api";
import { errorText } from "@/lib/error-text";
import { fmtPrice } from "@/lib/format";
import { useT } from "@/lib/locale";
import { useApi } from "@/lib/use-api";
import { isUuid } from "@/lib/uuid";
import { ErrorPanel, Skeleton } from "./states";

/*
 * Stand-in for the hosted payment page while the backend has no Chargily key:
 * the API's demo provider sends the patient here (GET /payments/:id and
 * POST /payments/:id/demo-settle are the only calls). It takes no card data and
 * moves no money. The amount shown is the one the server stored for this
 * payment, never one from the link. "Paying" settles the payment the way the
 * Chargily webhook would, except webhook_verified stays false, so the
 * reservation page still says it is unverified.
 */
export function DemoPay({ reservationId, paymentId }: { reservationId: string; paymentId: string }) {
  const { t } = useT();
  const router = useRouter();
  const [method, setMethod] = useState<"edahabia" | "cib">("edahabia");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valid = isUuid(reservationId) && isUuid(paymentId);
  const load = useCallback((signal: AbortSignal) => getPayment(paymentId, signal), [paymentId]);
  const payment = useApi(valid ? load : null);

  const back = (outcome: "returned" | "cancelled") => router.push(`/reservation/${reservationId}?checkout=${outcome}`);
  const settle = async (outcome: "paid" | "failed") => {
    setBusy(true);
    setError(null);
    try {
      await settleDemoPayment(paymentId, outcome);
      back(outcome === "paid" ? "returned" : "cancelled");
    } catch (err) {
      setBusy(false);
      setError(errorText(t, err));
    }
  };

  return (
    <section className="dusk-band min-h-[80vh]">
      <div className="mx-auto max-w-md px-4 pt-28 pb-20 sm:px-6">
        <div className="flex items-start gap-3 rounded-xl bg-amber-soft px-4 py-3 text-sm text-amber-ink">
          <FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            <strong>{t("pay.test")}</strong> {t("pay.testBody")}
          </p>
        </div>

        <div className="surface mt-5 rounded-card p-6 text-ink">
          {!valid ? (
            <h1 className="text-muted">{t("pay.incomplete")}</h1>
          ) : payment.status === "loading" || payment.status === "idle" ? (
            <Skeleton variant="card" />
          ) : payment.status === "error" ? (
            <ErrorPanel error={payment.error} onRetry={payment.reload} />
          ) : payment.data.status !== "pending" ? (
            <>
              <h1 className="text-muted">{t("pay.alreadyDone")}</h1>
              <button type="button" onClick={() => back("returned")} className="mt-4 text-sm font-medium text-green underline underline-offset-4">
                {t("pay.backToReservation")}
              </button>
            </>
          ) : (
            <>
              <h1 className="text-sm text-muted">{t("pay.deposit")}</h1>
              <p className="mt-1 font-mono text-4xl font-medium nums">{fmtPrice(Number(payment.data.amount_dzd))}</p>
              <p className="mt-1 truncate font-mono text-xs text-muted">{t("pay.ref", { ref: paymentId })}</p>

              <fieldset className="mt-6">
                <legend className="text-sm font-medium">{t("pay.with")}</legend>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {(["edahabia", "cib"] as const).map((m) => (
                    <label
                      key={m}
                      className="flex cursor-pointer items-center gap-2 rounded-xl px-3 py-3 text-sm ring-1 ring-line has-[:checked]:bg-green-soft has-[:checked]:ring-2 has-[:checked]:ring-green has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ink"
                    >
                      <input type="radio" name="method" value={m} checked={method === m} onChange={() => setMethod(m)} className="sr-only" />
                      <CreditCard className="size-4" aria-hidden />
                      {m === "edahabia" ? "Edahabia" : "CIB"}
                    </label>
                  ))}
                </div>
              </fieldset>

              {error && (
                <p role="alert" className="mt-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                  {error}
                </p>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => settle("paid")}
                className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-green font-medium text-white hover:bg-green-700 disabled:opacity-70"
              >
                {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Lock className="size-4" aria-hidden />}
                {busy ? t("pay.processing") : t("pay.pay", { price: fmtPrice(Number(payment.data.amount_dzd)) })}
              </button>
              <button type="button" disabled={busy} onClick={() => settle("failed")} className="mt-3 w-full text-center text-sm text-muted hover:text-ink">
                {t("common.cancel")}
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
