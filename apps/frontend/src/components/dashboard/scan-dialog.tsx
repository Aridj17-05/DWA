"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Camera, Plus, ScanLine, X } from "lucide-react";
import { MEDICINE_QUERY_MIN, apiErrorKey, isAuthError, searchCatalogue, type CatalogueMedicine, type StockBatch } from "@/lib/api";
import { dciText, medLabel, medName, strengthText } from "@/lib/format";
import { useT } from "@/lib/locale";

type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
declare global {
  interface Window {
    BarcodeDetector?: new (opts: { formats: string[] }) => Detector;
  }
}

type Result =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "added"; batch: StockBatch }
  | { kind: "pickBatch"; batches: StockBatch[] }
  | { kind: "pickMedicine"; medicines: CatalogueMedicine[] }
  | { kind: "unknown" }
  | { kind: "error"; message: string };

/*
 * Scan a box (camera, where the browser can read barcodes) or type its code,
 * then press Enter. In order:
 *   1. a batch here with exactly this batch number: one more box on it;
 *   2. otherwise the catalogue: one medicine with exactly this EAN opens
 *      "Add a batch" with it chosen;
 *   3. several candidates: the pharmacist picks; none: an error.
 * Nothing changes without an exact match or an explicit choice.
 */
export function ScanDialog({
  batches,
  disabled,
  onIncrement,
  onNewBatch,
}: {
  /** The stock list as last loaded from the server. */
  batches: StockBatch[];
  disabled: boolean;
  /** Adds one box on the server; resolves with the updated batch, or null if it failed (the stock manager shows why). */
  onIncrement: (batch: StockBatch) => Promise<StockBatch | null>;
  onNewBatch: (medicine: CatalogueMedicine) => void;
}) {
  const { t } = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [result, setResult] = useState<Result>({ kind: "idle" });
  const [camera, setCamera] = useState<"off" | "on" | "unsupported" | "denied">("off");
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const busy = useRef(false);

  const stop = () => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  };

  const start = async () => {
    if (!window.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) return setCamera("unsupported");
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      setCamera("on");
    } catch {
      setCamera("denied");
    }
  };

  const increment = async (batch: StockBatch) => {
    setResult({ kind: "busy" });
    const updated = await onIncrement(batch);
    setResult(updated ? { kind: "added", batch: updated } : { kind: "idle" });
  };

  const newBatch = (medicine: CatalogueMedicine) => {
    close();
    onNewBatch(medicine);
  };

  const lookUp = async (raw: string) => {
    const value = raw.trim();
    if (!value || busy.current) return;
    busy.current = true;
    try {
      // 1. One of this pharmacy's batches, by its exact batch number.
      const own = batches.filter((b) => b.batch_barcode === value);
      if (own.length === 1) return await increment(own[0]);
      if (own.length > 1) return setResult({ kind: "pickBatch", batches: own });

      // 2. The national catalogue.
      if (value.length < MEDICINE_QUERY_MIN) return setResult({ kind: "unknown" });
      setResult({ kind: "busy" });
      let found: CatalogueMedicine[];
      try {
        found = await searchCatalogue(value, 10);
      } catch (e) {
        if (isAuthError(e)) return router.replace("/login");
        const key = apiErrorKey(e);
        return setResult({ kind: "error", message: t(key === "network_error" ? "common.networkError" : key === "forbidden" ? "common.forbidden" : "common.genericError") });
      }
      const exact = found.filter((m) => m.barcode_ean === value);
      if (exact.length === 1) return newBatch(exact[0]);
      if (exact.length > 1) return setResult({ kind: "pickMedicine", medicines: exact });
      // No exact barcode: names that look alike are only suggestions.
      if (found.length > 0) return setResult({ kind: "pickMedicine", medicines: found });
      setResult({ kind: "unknown" });
    } finally {
      busy.current = false;
    }
  };

  // The camera loop below outlives renders: it calls the latest lookUp, which sees the latest stock list.
  const lookUpRef = useRef(lookUp);
  useEffect(() => {
    lookUpRef.current = lookUp;
  });

  // While the camera is on, look for a barcode a few times a second.
  useEffect(() => {
    if (camera !== "on" || !video.current || !stream.current || !window.BarcodeDetector) return;
    const v = video.current;
    v.srcObject = stream.current;
    void v.play();
    const detector = new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "code_128", "data_matrix"] });
    let alive = true;
    const loop = async () => {
      if (!alive) return;
      try {
        const found = await detector.detect(v);
        if (found[0]) {
          const value = found[0].rawValue;
          stop();
          setCamera("off");
          setCode(value);
          void lookUpRef.current(value);
          return;
        }
      } catch {}
      setTimeout(loop, 300);
    };
    void loop();
    return () => {
      alive = false;
    };
  }, [camera]);

  function close() {
    stop();
    setCamera("off");
    setCode("");
    setResult({ kind: "idle" });
    setOpen(false);
  }

  return (
    <Dialog.Root open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <Dialog.Trigger disabled={disabled} className="flex h-10 items-center gap-2 rounded-xl bg-surface px-4 text-sm font-medium ring-1 ring-line hover:ring-ink/30 disabled:opacity-50">
        <ScanLine className="size-4" aria-hidden /> {t("scan.button")}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="cmd-overlay fixed inset-0 z-50 bg-ink/30 backdrop-blur-[2px]" />
        <Dialog.Content className="cmd-panel surface fixed top-[10vh] left-1/2 z-50 max-h-[85vh] w-[min(440px,calc(100vw-2rem))] -translate-x-1/2 overflow-y-auto rounded-card p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="font-display text-xl font-semibold">{t("scan.button")}</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-muted">{t("scan.desc")}</Dialog.Description>
            </div>
            <Dialog.Close aria-label={t("common.close")} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-paper hover:text-ink">
              <X className="size-4" />
            </Dialog.Close>
          </div>

          {camera === "on" ? (
            <div className="relative mt-5 overflow-hidden rounded-xl bg-ink">
              <video ref={video} muted playsInline className="aspect-video w-full object-cover" />
              <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-neon/80" aria-hidden />
            </div>
          ) : (
            <button type="button" onClick={start} className="mt-5 flex h-24 w-full flex-col items-center justify-center gap-2 rounded-xl bg-paper text-sm font-medium ring-1 ring-line hover:ring-ink/30">
              <Camera className="size-5" aria-hidden />
              {t("scan.camera")}
            </button>
          )}
          {camera === "unsupported" && <p className="mt-2 text-xs text-muted">{t("scan.unsupported")}</p>}
          {camera === "denied" && <p className="mt-2 text-xs text-danger">{t("scan.denied")}</p>}

          <form
            className="mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              void lookUp(code);
            }}
          >
            <label className="block">
              <span className="text-sm font-medium">{t("scan.code")}</span>
              <span className="mt-1.5 flex gap-2">
                <input
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    setResult({ kind: "idle" });
                  }}
                  inputMode="numeric"
                  autoComplete="off"
                  dir="ltr"
                  className="h-11 min-w-0 flex-1 rounded-xl bg-paper px-3 font-mono ring-1 ring-line outline-none focus:ring-2 focus:ring-green"
                />
                <button type="submit" disabled={!code.trim() || result.kind === "busy"} className="h-11 shrink-0 rounded-xl bg-green px-4 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50">
                  {t("scan.lookup")}
                </button>
              </span>
              <span className="mt-1 block text-xs text-muted">{t("scan.codeHint")}</span>
            </label>
          </form>

          <div aria-live="polite" className="mt-4">
            {result.kind === "busy" && <p className="text-sm text-muted">{t("add.searching")}</p>}
            {result.kind === "added" && (
              <p role="status" className="rounded-lg bg-green-soft px-3 py-2 text-sm text-green">
                {medName({ commercial_name: result.batch.medicine_name })} · {t("scan.added", { batch: result.batch.batch_barcode, n: result.batch.total_quantity })}
              </p>
            )}
            {result.kind === "unknown" && <p className="rounded-lg bg-amber-soft px-3 py-2 text-sm text-amber-ink">{t("scan.unknown")}</p>}
            {result.kind === "error" && (
              <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                {result.message}
              </p>
            )}
            {result.kind === "pickBatch" && (
              <ul className="space-y-2">
                {result.batches.map((b) => (
                  <li key={b.id} className="flex items-center gap-2 rounded-xl bg-paper px-3 py-2 text-sm ring-1 ring-line">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">
                        {medName({ commercial_name: b.medicine_name })} <span className="font-mono text-xs text-muted">{strengthText(b.strength)}</span>
                      </span>
                      <span className="block font-mono text-xs text-muted" dir="ltr">
                        {b.batch_barcode} · {b.expiry_date}
                      </span>
                    </span>
                    <button type="button" onClick={() => void increment(b)} className="inline-flex h-8 items-center gap-1 rounded-lg bg-green px-2.5 text-xs font-medium text-white hover:bg-green-700">
                      <Plus className="size-3.5" aria-hidden /> {t("scan.received")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {result.kind === "pickMedicine" && (
              <>
                <p className="text-sm font-medium">{t("scan.pick")}</p>
                <ul className="mt-2 max-h-60 divide-y divide-line/70 overflow-y-auto rounded-xl ring-1 ring-line">
                  {result.medicines.map((m) => (
                    <li key={m.id}>
                      <button type="button" onClick={() => newBatch(m)} className="block w-full px-3 py-2 text-start hover:bg-paper">
                        <span className="block text-sm font-medium">{medLabel(m)}</span>
                        <span className="block text-xs text-muted">
                          {dciText(m)}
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
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
