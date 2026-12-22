"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState } from "react";
import { Check, Copy, Phone, Send, Users, X } from "lucide-react";
import { searchMedicines, type GeoPoint, type SearchResultItem } from "@/lib/api";
import { fmtKm, medLabel, medName } from "@/lib/format";
import { useT } from "@/lib/locale";
import { ErrorPanel, Skeleton } from "../states";

/** How many colleagues to show. */
const SHOWN = 5;

type From = { id: string; name: string; wilaya: string; location: GeoPoint | null };
type Medicine = { id: string; commercial_name: string; strength: string | null };
type Found = { status: "loading" } | { status: "error"; error: unknown } | { status: "ready"; rows: SearchResultItem[] };

/*
 * Out of something? See which colleagues nearby have it, with the same search
 * a patient runs (GET /search, which records nothing), and send the patient
 * there with a ready-made text. The search goes by name, so only rows for this
 * exact medicine are kept.
 */
export function ReferDialog({ from, medicine }: { from: From; medicine: Medicine }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setCopied(null);
      }}
    >
      {/* The name starts with the visible word, so a voice-control user can say it (WCAG 2.5.3); screen readers also hear which medicine. */}
      <Dialog.Trigger className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-green ring-1 ring-line hover:bg-green-soft">
        <Users className="size-3.5" aria-hidden /> {t("ref.button")}
        <span className="sr-only">: {t("ref.buttonLabel", { name: medName(medicine) })}</span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="cmd-overlay fixed inset-0 z-50 bg-ink/30 backdrop-blur-[2px]" />
        <Dialog.Content className="cmd-panel surface fixed top-[12vh] left-1/2 z-50 w-[min(520px,calc(100vw-2rem))] -translate-x-1/2 rounded-card p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="font-display text-xl font-semibold">{t("ref.title", { name: medName(medicine) })}</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-muted">{t("ref.desc")}</Dialog.Description>
            </div>
            <Dialog.Close aria-label={t("common.close")} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-paper hover:text-ink">
              <X className="size-4" />
            </Dialog.Close>
          </div>
          {/* Mounted only while open: each opening reads the current stock again. */}
          {open && <Colleagues from={from} medicine={medicine} copied={copied} onCopied={setCopied} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Colleagues({ from, medicine, copied, onCopied }: { from: From; medicine: Medicine; copied: string | null; onCopied: (id: string) => void }) {
  const { t } = useT();
  const [found, setFound] = useState<Found>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    // Nearest first from the pharmacy's map point; without one, the pharmacies of its wilaya.
    const where = from.location ? { lat: from.location.lat, lng: from.location.lng } : { wilaya: from.wilaya };
    // log: false: a pharmacist checking colleagues is not a patient's missed search
    searchMedicines({ q: medicine.commercial_name, in_stock: true, allow_equivalents: false, limit: 100, log: false, ...where }, controller.signal).then(
      (res) =>
        setFound({
          status: "ready",
          rows: res.results.filter((r) => r.medicine_id === medicine.id && r.pharmacy_id !== from.id).slice(0, SHOWN),
        }),
      (error: unknown) => {
        if (!controller.signal.aborted) setFound({ status: "error", error });
      },
    );
    return () => controller.abort();
  }, [from.id, from.location, from.wilaya, medicine.id, medicine.commercial_name, attempt]);

  /** The text the patient gets, in the language of the dashboard. */
  const message = (r: SearchResultItem) =>
    t("ref.message", { medicine: medLabel(medicine), pharmacy: r.pharmacy_name, address: r.address, commune: r.commune, from: from.name }) +
    (r.phone ? ` ${t("ref.messagePhone", { phone: r.phone })}` : "");

  if (found.status === "loading") return <Skeleton variant="list" count={2} className="mt-5" />;
  if (found.status === "error")
    return (
      <ErrorPanel
        error={found.error}
        onRetry={() => {
          setFound({ status: "loading" });
          setAttempt((n) => n + 1);
        }}
      />
    );
  if (found.rows.length === 0) return <p className="mt-6 rounded-lg bg-paper p-4 text-sm text-muted">{t("ref.none")}</p>;

  const picked = found.rows.find((r) => r.pharmacy_id === copied);
  return (
    <>
      <ul className="mt-5 divide-y divide-line/70">
        {found.rows.map((r) => (
          <li key={r.pharmacy_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{r.pharmacy_name}</span>
              <span className="block text-xs text-muted">
                {r.commune}
                {r.distance_meters !== null && (
                  <>
                    {" "}
                    · <span className="font-mono">{fmtKm(r.distance_meters)}</span>
                  </>
                )}{" "}
                · <span className="font-mono">{t("common.boxes", { n: r.total_available })}</span>
              </span>
            </span>
            {r.phone && (
              <a href={`tel:${r.phone.replace(/\s/g, "")}`} aria-label={t("ref.callLabel", { name: r.pharmacy_name })} className="grid size-8 place-items-center rounded-lg text-muted ring-1 ring-line hover:text-ink">
                <Phone className="size-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={async () => {
                // The text is also shown below, so a refused clipboard still leaves it readable.
                await navigator.clipboard?.writeText(message(r)).catch(() => undefined);
                onCopied(r.pharmacy_id);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-green px-3 text-xs font-medium text-white hover:bg-green-700"
            >
              {copied === r.pharmacy_id ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
              {copied === r.pharmacy_id ? t("ref.copied") : t("ref.copy")}
            </button>
            <a href={`sms:?body=${encodeURIComponent(message(r))}`} aria-label={t("ref.sms")} className="grid size-8 place-items-center rounded-lg text-muted ring-1 ring-line hover:text-ink">
              <Send className="size-3.5 rtl:-scale-x-100" />
            </a>
          </li>
        ))}
      </ul>
      {picked && (
        <p className="mt-4 rounded-lg bg-paper p-3 text-xs text-muted" role="status">
          {message(picked)}
        </p>
      )}
    </>
  );
}
