"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Send } from "lucide-react";
import {
  answerPrescription,
  apiErrorKey,
  isAuthError,
  listPharmacies,
  listPharmacyPrescriptions,
  type Availability,
  type InboxPrescription,
  type PublicPharmacy,
} from "@/lib/api";
import type { MessageKey } from "@/lib/i18n";
import { useT } from "@/lib/locale";
import { ErrorPanel, Skeleton } from "../states";

/** What the inbox needs of the pharmacy. The server takes the pharmacist from the session cookie. */
type Pharmacy = { id: string; wilaya: string };

/** Read again this often while the page is visible. Photo links last 5 minutes, so they stay fresh. */
const POLL_MS = 60_000;
const NOTE_MAX = 500;
const AVAILABILITIES: Availability[] = ["available", "partial", "unavailable"];
const AVAIL_KEY: Record<Availability, MessageKey> = { available: "avail.available", partial: "avail.partial", unavailable: "avail.unavailable" };

type Load = { status: "loading" } | { status: "error"; error: unknown } | { status: "ready"; items: InboxPrescription[] };

/*
 * Prescriptions sent to this pharmacy's wilaya, from the server, newest first.
 * Every pharmacy there sees them and answers once: what it has, a note, and
 * optionally a colleague to send the patient to. The patient's phone is not
 * shown: the patient reads the answers on their own page.
 */
export function PrescriptionsInbox({ pharmacy }: { pharmacy: Pharmacy }) {
  const { t } = useT();
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [notice, setNotice] = useState<string | null>(null);
  const [colleagues, setColleagues] = useState<PublicPharmacy[]>([]);
  const loadSeq = useRef(0);
  const inFlight = useRef<AbortController | null>(null);

  const fetchList = useCallback(() => {
    const seq = ++loadSeq.current;
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    listPharmacyPrescriptions(pharmacy.id, controller.signal).then(
      (items) => {
        if (seq === loadSeq.current) setLoad({ status: "ready", items });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (isAuthError(error)) return router.replace("/login");
        // A failed background read keeps the list; only the first one shows the error.
        if (seq === loadSeq.current) setLoad((prev) => (prev.status === "ready" ? prev : { status: "error", error }));
      },
    );
  }, [pharmacy.id, router]);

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

  // Colleagues to refer to: the other pharmacies of the wilaya. Without them, answering still works.
  useEffect(() => {
    const controller = new AbortController();
    listPharmacies({ wilaya: pharmacy.wilaya, limit: 200 }, controller.signal).then(
      (rows) => setColleagues(rows.filter((p) => p.id !== pharmacy.id).sort((a, b) => a.name.localeCompare(b.name))),
      () => undefined,
    );
    return () => controller.abort();
  }, [pharmacy.id, pharmacy.wilaya]);

  const retry = () => {
    setLoad({ status: "loading" });
    fetchList();
  };

  /** The server took the answer: mark it answered here, and drop any older read still on its way. */
  const markAnswered = (id: string) => {
    loadSeq.current++;
    setLoad((prev) =>
      prev.status !== "ready"
        ? prev
        : { status: "ready", items: prev.items.map((rx) => (rx.id === id ? { ...rx, answered_by_us: true, responses_count: rx.responses_count + 1 } : rx)) },
    );
  };

  const items = load.status === "ready" ? load.items : [];
  const waiting = items.filter((rx) => !rx.answered_by_us).length;

  return (
    <section id="prescriptions" className="surface mt-6 scroll-mt-6 rounded-card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
          <FileText className="size-4 text-green" aria-hidden /> {t("rxi.title")}
        </h2>
        {waiting > 0 && <span className="rounded-full bg-green px-2 py-0.5 font-mono text-xs font-medium text-white">{t("rxi.toAnswer", { n: waiting })}</span>}
        <span className="ms-auto text-xs text-muted">{t("rxi.scope", { wilaya: pharmacy.wilaya })}</span>
      </div>
      {notice && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {notice}
        </p>
      )}
      {load.status === "loading" ? (
        <Skeleton variant="card" count={2} className="mt-4" />
      ) : load.status === "error" ? (
        apiErrorKey(load.error) === "forbidden" ? (
          <p role="alert" className="mt-4 rounded-xl bg-paper px-4 py-6 text-center text-sm">
            {t("common.forbidden")}
          </p>
        ) : (
          <ErrorPanel error={load.error} onRetry={retry} />
        )
      ) : items.length === 0 ? (
        <p className="mt-4 rounded-xl bg-paper px-4 py-6 text-center text-sm text-muted">{t("rxi.empty")}</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {items.map((rx) => (
            <PrescriptionItem
              key={rx.id}
              rx={rx}
              pharmacyId={pharmacy.id}
              colleagues={colleagues}
              onAnswered={() => markAnswered(rx.id)}
              onStale={(key) => {
                setNotice(t(key));
                fetchList();
              }}
              onPhotoExpired={fetchList}
              onNotice={setNotice}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function PrescriptionItem({
  rx,
  pharmacyId,
  colleagues,
  onAnswered,
  onStale,
  onPhotoExpired,
  onNotice,
}: {
  rx: InboxPrescription;
  pharmacyId: string;
  colleagues: PublicPharmacy[];
  onAnswered: () => void;
  /** The prescription changed on the server (answered elsewhere, closed): show why and read the list again. */
  onStale: (key: MessageKey) => void;
  /** The photo link stopped working: read the list again for a new one. */
  onPhotoExpired: () => void;
  onNotice: (text: string | null) => void;
}) {
  const { t, intl } = useT();
  const router = useRouter();
  const time = new Intl.DateTimeFormat(intl, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Algiers" });
  const [zoom, setZoom] = useState(false);
  const [availability, setAvailability] = useState<Availability>("available");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Ask for a new link once per link: a photo that is really missing must not loop.
  const retriedPhoto = useRef<string | null>(null);
  const others = rx.responses_count - (rx.answered_by_us ? 1 : 0);
  // A pharmacy that has everything doesn't refer the patient elsewhere (the server refuses it too).
  const canRefer = availability !== "available";

  const submit = async (form: HTMLFormElement) => {
    if (pending) return;
    const d = new FormData(form);
    const note = String(d.get("message") ?? "").trim();
    const referred = canRefer ? String(d.get("referred") ?? "") : "";
    setPending(true);
    setError(null);
    onNotice(null);
    try {
      await answerPrescription(rx.id, {
        pharmacy_id: pharmacyId,
        availability_status: availability,
        ...(note ? { response_notes: note } : {}),
        referred_pharmacy_id: referred || null,
      });
      onAnswered();
    } catch (e) {
      if (isAuthError(e)) return router.replace("/login");
      const code = apiErrorKey(e);
      if (code === "already_answered") return onStale("rxi.already");
      if (code === "illegal_transition") return onStale("rxi.closed");
      setError(t(code === "forbidden" ? "common.forbidden" : code === "network_error" ? "common.networkError" : "common.genericError"));
    } finally {
      setPending(false);
    }
  };

  return (
    <li className="flex gap-4 rounded-xl p-3 ring-1 ring-line">
      <button type="button" onClick={() => setZoom((z) => !z)} className={`shrink-0 overflow-hidden rounded-lg bg-paper ring-1 ring-line ${zoom ? "w-56" : "w-20"} transition-[width] duration-200`} aria-label={zoom ? t("rxi.shrink") : t("rxi.enlarge")}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a signed link that expires in 5 minutes, on the API or Supabase */}
        <img
          src={rx.image_url}
          alt={t("rxi.photo")}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
          onError={() => {
            if (retriedPhoto.current === rx.image_url) return;
            retriedPhoto.current = rx.image_url;
            onPhotoExpired();
          }}
        />
      </button>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-mono text-xs text-muted">
          {time.format(Date.parse(rx.created_at))}
          {others > 0 && <> · {t("rxi.others", { n: others })}</>}
        </p>
        {/* <q> draws the quote marks of the page's language; dir="auto" lays out a note written in another script correctly. */}
        {rx.patient_notes && (
          <p className="mt-1">
            <q dir="auto">{rx.patient_notes}</q>
          </p>
        )}
        {rx.answered_by_us ? (
          <p className="mt-2 rounded-lg bg-green-soft px-3 py-2 text-green">{t("rxi.answered")}</p>
        ) : (
          <form
            noValidate
            aria-busy={pending}
            className="mt-2 grid gap-2 sm:grid-cols-[auto_1fr]"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(e.currentTarget);
            }}
          >
            <label className="block">
              <span className="sr-only">{t("rxi.availability")}</span>
              <select
                name="availability"
                value={availability}
                onChange={(e) => setAvailability(e.target.value as Availability)}
                className="h-9 w-full rounded-lg bg-paper px-2 ring-1 ring-line outline-none focus:ring-2 focus:ring-green"
              >
                {AVAILABILITIES.map((a) => (
                  <option key={a} value={a}>
                    {t(AVAIL_KEY[a])}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="sr-only">{t("rxi.messageLabel")}</span>
              <input name="message" maxLength={NOTE_MAX} placeholder={t("rxi.messagePh")} className="h-9 w-full min-w-0 rounded-lg bg-paper px-3 ring-1 ring-line outline-none focus:ring-2 focus:ring-green" />
            </label>
            <label className="block">
              <span className="sr-only">{t("rxi.referLabel")}</span>
              <select name="referred" defaultValue="" disabled={!canRefer} className="h-9 w-full rounded-lg bg-paper px-2 ring-1 ring-line outline-none focus:ring-2 focus:ring-green disabled:opacity-50">
                <option value="">{t("rxi.noReferral")}</option>
                {colleagues.map((c) => (
                  <option key={c.id} value={c.id}>
                    {t("rxi.referTo", { name: `${c.name} (${c.commune})` })}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={pending} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-green px-3 text-xs font-medium text-white hover:bg-green-700 disabled:opacity-60 sm:justify-self-start">
              <Send className="size-3.5 rtl:-scale-x-100" aria-hidden /> {t("rxi.answer")}
            </button>
            {error && (
              <p role="alert" className="text-xs text-danger sm:col-span-2">
                {error}
              </p>
            )}
          </form>
        )}
      </div>
    </li>
  );
}
