"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { Search, X } from "lucide-react";
import {
  MAX_BOXES,
  MEDICINE_QUERY_MAX,
  MEDICINE_QUERY_MIN,
  addBatch,
  apiErrorKey,
  isApiError,
  isAuthError,
  searchCatalogue,
  type CatalogueMedicine,
} from "@/lib/api";
import { dciText, medLabel, strengthText, medName } from "@/lib/format";
import { useT } from "@/lib/locale";
import type { MessageKey } from "@/lib/i18n";
import { ErrorPanel, Skeleton } from "../states";

const field = "mt-1.5 h-11 w-full rounded-xl bg-paper px-3 ring-1 ring-line outline-none focus:ring-2 focus:ring-green aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-danger";

type FieldName = "medicine_id" | "batch_barcode" | "expiry_date" | "total_quantity" | "production_date" | "price_dzd" | "low_stock_threshold";
type FieldErrors = Partial<Record<FieldName, string>>;

/** Today in Algeria as YYYY-MM-DD: the same "today" the server checks expiry dates against. */
const algiersToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Algiers" }).format(new Date());

/**
 * The server reports form errors as "field: message; field: message"
 * (errors.ts). Returns the fields it names, with their own message.
 */
function invalidFields(message: string): Map<string, string> {
  const fields = new Map<string, string>();
  for (const part of message.split("; ")) {
    const at = part.indexOf(": ");
    if (at > 0) fields.set(part.slice(0, at), part.slice(at + 2));
  }
  return fields;
}

/*
 * Receive a delivery: one pharmacy_stock row per physical batch, added on the
 * server. The medicine comes from the national catalogue (GET /medicines).
 * Opened and closed by the stock manager, which renders a fresh one each time.
 */
export function AddBatchDialog({
  pharmacyId,
  open,
  onOpenChange,
  initialMedicine,
  onCreated,
}: {
  pharmacyId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Preselected, for example after scanning a box. */
  initialMedicine?: CatalogueMedicine;
  onCreated: () => void;
}) {
  const { t } = useT();
  const router = useRouter();
  const ids = useId();
  const [medicine, setMedicine] = useState<CatalogueMedicine | null>(initialMedicine ?? null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const today = algiersToday();

  const errorProps = (name: FieldName) =>
    errors[name] ? { "aria-invalid": true as const, "aria-describedby": `${ids}-${name}-error` } : {};
  const errorText = (name: FieldName) =>
    errors[name] ? (
      <span id={`${ids}-${name}-error`} className="mt-1 block text-xs text-danger">
        {errors[name]}
      </span>
    ) : null;

  const submit = async (form: HTMLFormElement) => {
    if (pending) return;
    if (!medicine) {
      setErrors({ medicine_id: t("add.pickError") });
      return;
    }
    const d = new FormData(form);
    const text = (name: string) => String(d.get(name) ?? "").trim();
    // Empty number fields are sent as null and the server explains what's missing.
    const num = (name: string) => (text(name) === "" ? null : Number(text(name)));
    const qty = num("qty");
    const threshold = num("threshold");

    setPending(true);
    setErrors({});
    setFormError(null);
    try {
      await addBatch(pharmacyId, {
        medicine_id: medicine.id,
        batch_barcode: text("batch"),
        expiry_date: text("expiry"),
        production_date: text("production") || null,
        total_quantity: qty as number,
        price_dzd: num("price"),
        ...(threshold === null ? {} : { low_stock_threshold: threshold }),
      });
    } catch (e) {
      setPending(false);
      if (isAuthError(e)) {
        router.replace("/login");
        return;
      }
      const code = apiErrorKey(e);
      if (code === "unique_violation") return setErrors({ batch_barcode: t("add.duplicate") });
      if (code === "not_found") return setErrors({ medicine_id: t("add.pickError") });
      if (code === "forbidden") return setFormError(t("common.forbidden"));
      if (code === "validation_failed" && isApiError(e)) {
        const bad = invalidFields(e.message);
        const next: FieldErrors = {};
        const key = (k: MessageKey, vars?: Record<string, number>) => t(k, vars);
        if (bad.has("medicine_id")) next.medicine_id = key("add.pickError");
        if (bad.has("batch_barcode")) next.batch_barcode = key("add.batchError");
        if (bad.has("expiry_date")) next.expiry_date = key(/expired/i.test(bad.get("expiry_date")!) ? "add.expiredError" : "add.expiryError");
        if (bad.has("production_date")) next.production_date = key("add.productionError");
        if (bad.has("total_quantity")) next.total_quantity = qty !== null && qty > MAX_BOXES ? key("dash.qtyMax", { n: MAX_BOXES }) : key("add.qtyError");
        if (bad.has("price_dzd")) next.price_dzd = key("add.priceError");
        if (bad.has("low_stock_threshold")) next.low_stock_threshold = key("add.thresholdError");
        if (Object.keys(next).length) return setErrors(next);
      }
      return setFormError(t(code === "network_error" ? "common.networkError" : "common.genericError"));
    }
    // Only after the server said yes.
    setPending(false);
    onCreated();
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Overlay className="cmd-overlay fixed inset-0 z-50 bg-ink/30 backdrop-blur-[2px]" />
        <Dialog.Content className="cmd-panel surface fixed top-[6vh] left-1/2 z-50 max-h-[90vh] w-[min(520px,calc(100vw-2rem))] -translate-x-1/2 overflow-y-auto rounded-card p-6">
          <div className="flex items-start justify-between">
            <div>
              <Dialog.Title className="font-display text-xl font-semibold">{t("add.title")}</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-muted">{t("add.desc")}</Dialog.Description>
            </div>
            <Dialog.Close aria-label={t("common.close")} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-paper hover:text-ink">
              <X className="size-4" />
            </Dialog.Close>
          </div>

          <form
            noValidate
            aria-busy={pending}
            className="mt-6 grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(e.currentTarget);
            }}
          >
            <div className="sm:col-span-2">
              <span id={`${ids}-medicine-label`} className="text-sm font-medium">
                {t("add.medicine")}
              </span>
              {medicine ? (
                <div className="mt-1.5 flex items-center gap-3 rounded-xl bg-green-soft px-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">
                      {medName(medicine)} <span className="font-mono text-xs text-muted">{strengthText(medicine.strength)}</span>
                    </span>
                    <span className="block text-xs text-muted">
                      {dciText(medicine)}
                      {medicine.dosage_form ? ` · ${medicine.dosage_form.toLowerCase()}` : ""}
                    </span>
                  </span>
                  <button type="button" onClick={() => setMedicine(null)} className="shrink-0 text-sm font-medium text-green underline underline-offset-4">
                    {t("add.change")}
                  </button>
                </div>
              ) : (
                <MedicinePicker labelledBy={`${ids}-medicine-label`} invalid={!!errors.medicine_id} describedBy={errors.medicine_id ? `${ids}-medicine_id-error` : undefined} onPick={(m) => {
                  setMedicine(m);
                  setErrors((prev) => ({ ...prev, medicine_id: undefined }));
                }} />
              )}
              {errorText("medicine_id")}
            </div>
            <label className="block">
              <span className="text-sm font-medium">{t("add.batch")}</span>
              <input name="batch" dir="ltr" autoComplete="off" maxLength={64} className={`${field} font-mono`} {...errorProps("batch_barcode")} />
              {errorText("batch_barcode")}
            </label>
            <label className="block">
              <span className="text-sm font-medium">{t("add.boxes")}</span>
              <input name="qty" type="number" min={0} max={MAX_BOXES} defaultValue={10} inputMode="numeric" className={`${field} font-mono`} {...errorProps("total_quantity")} />
              {errorText("total_quantity")}
            </label>
            <label className="block">
              <span className="text-sm font-medium">{t("add.expiry")}</span>
              <input name="expiry" type="date" min={today} className={`${field} font-mono text-sm`} {...errorProps("expiry_date")} />
              {errorText("expiry_date")}
            </label>
            <label className="block">
              <span className="text-sm font-medium">{t("add.production")}</span>
              <input name="production" type="date" max={today} className={`${field} font-mono text-sm`} {...errorProps("production_date")} />
              {errorText("production_date")}
            </label>
            <label className="block">
              <span className="text-sm font-medium">{t("add.price")}</span>
              <input name="price" type="number" min={0} step="0.01" inputMode="decimal" placeholder="DA" className={`${field} font-mono`} {...errorProps("price_dzd")} />
              {errorText("price_dzd")}
            </label>
            <label className="block">
              <span className="text-sm font-medium">{t("add.threshold")}</span>
              <input name="threshold" type="number" min={0} defaultValue={5} inputMode="numeric" className={`${field} font-mono`} {...errorProps("low_stock_threshold")} />
              {errorText("low_stock_threshold")}
            </label>
            {formError && (
              <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger sm:col-span-2">
                {formError}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
              <Dialog.Close disabled={pending} className="h-10 rounded-xl px-4 text-sm font-medium text-muted hover:text-ink disabled:opacity-50">
                {t("common.cancel")}
              </Dialog.Close>
              <button type="submit" disabled={pending} className="h-10 rounded-xl bg-green px-4 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-60">
                {pending ? t("add.adding") : t("add.submit")}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type Found = { q: string; items: CatalogueMedicine[] } | { q: string; error: unknown };

/*
 * Search the national catalogue as the pharmacist types: from 2 characters,
 * 250 ms after the last key. Each result remembers its query, so an older
 * answer arriving late is never shown for a newer query.
 */
function MedicinePicker({ labelledBy, invalid, describedBy, onPick }: { labelledBy: string; invalid: boolean; describedBy?: string; onPick: (m: CatalogueMedicine) => void }) {
  const { t } = useT();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [attempt, setAttempt] = useState(0);
  const term = query.trim().slice(0, MEDICINE_QUERY_MAX);
  const searchable = term.length >= MEDICINE_QUERY_MIN;

  useEffect(() => {
    if (!searchable) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchCatalogue(term, 10, controller.signal).then(
        (items) => setFound({ q: term, items }),
        (error: unknown) => {
          if (controller.signal.aborted) return;
          if (isAuthError(error)) return router.replace("/login");
          setFound({ q: term, error });
        },
      );
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, searchable, attempt, router]);

  const current = found && found.q === term ? found : null;

  return (
    <div className="mt-1.5">
      <label className="flex h-11 items-center gap-2 rounded-xl bg-paper px-3 ring-1 ring-line focus-within:ring-2 focus-within:ring-green has-[[aria-invalid=true]]:ring-2 has-[[aria-invalid=true]]:ring-danger">
        <Search className="size-4 shrink-0 text-muted" aria-hidden />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-labelledby={labelledBy}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          placeholder={t("add.searchPh")}
          autoComplete="off"
          spellCheck={false}
          maxLength={MEDICINE_QUERY_MAX}
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
        />
      </label>
      <div className="mt-2" aria-live="polite">
        {!searchable ? (
          <p className="text-xs text-muted">{t("add.searchHint")}</p>
        ) : !current ? (
          <Skeleton variant="list" count={2} />
        ) : "error" in current ? (
          <ErrorPanel error={current.error} onRetry={() => setAttempt((n) => n + 1)} />
        ) : current.items.length === 0 ? (
          <p className="text-sm text-muted">{t("add.noMatch")}</p>
        ) : (
          <ul className="max-h-56 divide-y divide-line/70 overflow-y-auto rounded-xl ring-1 ring-line">
            {current.items.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => onPick(m)} className="block w-full px-3 py-2 text-start hover:bg-paper focus:bg-paper focus:outline-none">
                  <span className="block text-sm font-medium">{medLabel(m)}</span>
                  <span className="block text-xs text-muted">
                    {dciText(m)}
                    {m.dosage_form ? ` · ${m.dosage_form.toLowerCase()}` : ""}
                    {m.barcode_ean ? (
                      <span className="ms-1">
                        · {/* the dot stays between name and barcode in Arabic too */}
                        <span className="font-mono" dir="ltr">
                          {m.barcode_ean}
                        </span>
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
