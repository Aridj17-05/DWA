"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { LocateFixed, Loader2, Search, SearchX } from "lucide-react";
import { listPharmacies, searchMedicines, type MatchedMedicine, type PublicPharmacy, type SearchResultItem } from "@/lib/api";
import { DEFAULT_ORIGIN, dciText, fmtPriceRange, formText, medLabel, medName, pinStatus, strengthText } from "@/lib/format";
import { isOpenAt } from "@/lib/hours";
import { useApi } from "@/lib/use-api";
import { useNow } from "@/lib/use-now";
import { useT } from "@/lib/locale";
import { ChifaBadge } from "./pharmacy-meta";
import { NotifyMe } from "./notify-me";
import { RefillBanner } from "./reminders";
import { ResultRow, type ResultRowData } from "./result-row";
import type { MapPoint } from "./pharmacy-map";
import { ErrorPanel, Skeleton } from "./states";

const PharmacyMap = dynamic(() => import("./pharmacy-map"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-paper-2" />,
});

type Filters = { stocked: boolean; open: boolean; garde: boolean; chifa: boolean };
/** Rows asked from the API per page; "Show more" asks for the next page. */
const PAGE = 50;
/** Around the visitor's own position the search stays local; around the city centre nothing is cut off. */
const RADIUS_MINE = 50_000;
const RADIUS_WIDE = 500_000;

const hasStock = (r: SearchResultItem) => r.stock_status !== "out_of_stock" && r.total_available > 0;

/** The pharmacy columns a search row carries, for when the pharmacy list could not be read. */
const pharmacyOf = (r: SearchResultItem): PublicPharmacy => ({
  id: r.pharmacy_id,
  name: r.pharmacy_name,
  wilaya: r.wilaya,
  commune: r.commune,
  address: r.address,
  phone: r.phone,
  location: r.location,
  opening_hours: {},
  rating_avg: r.rating_avg,
  rating_count: 0,
  is_pro_active: r.is_pro_active,
  is_on_duty_now: r.is_on_duty_now,
  next_shift: null,
});

type MoreRows = { key: string; items: SearchResultItem[]; lastPageFull: boolean; loading: boolean; failed: boolean };

export function SearchView({ q, initial }: { q: string; initial: Filters }) {
  const { t } = useT();
  const router = useRouter();
  const now = useNow();
  const nowMs = now?.getTime() ?? null;
  const [draft, setDraft] = useState(q);
  const [filters, setFilters] = useState(initial);
  const [origin, setOrigin] = useState<{ lat: number; lng: number; mine: boolean }>({ ...DEFAULT_ORIGIN, mine: false });
  const [locating, setLocating] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);

  // Filters live in the URL so a result can be shared or reloaded as-is.
  const sync = (next: Filters, query = q) => {
    setFilters(next);
    const sp = new URLSearchParams();
    if (query) sp.set("q", query);
    if (next.stocked) sp.set("stocked", "1");
    if (next.open) sp.set("open", "1");
    if (next.garde) sp.set("garde", "1");
    if (next.chifa) sp.set("chifa", "1");
    router.replace(`/search${sp.size ? `?${sp}` : ""}`, { scroll: false });
  };

  // ── GET /search: stock, CHIFA and "de garde" are decided by the server ─────
  const searchParams = useMemo(
    () => ({
      q,
      lat: origin.lat,
      lng: origin.lng,
      radius_m: origin.mine ? RADIUS_MINE : RADIUS_WIDE,
      in_stock: filters.stocked || undefined,
      on_duty: filters.garde || undefined,
      chifa: filters.chifa || undefined,
    }),
    [q, origin, filters.stocked, filters.garde, filters.chifa],
  );
  const loadSearch = useCallback((signal: AbortSignal) => searchMedicines({ ...searchParams, limit: PAGE }, signal), [searchParams]);
  const search = useApi(q ? loadSearch : null);

  // Later pages. They belong to one set of search parameters and are dropped when those change.
  const searchKey = JSON.stringify(searchParams);
  const [more, setMore] = useState<MoreRows | null>(null);
  const extra = more && more.key === searchKey ? more : null;
  const firstPage = search.status === "ready" ? search.data.results : null;
  const hasMore = firstPage !== null && (extra ? extra.lastPageFull : firstPage.length >= PAGE);

  const loadMore = async () => {
    if (search.status !== "ready") return;
    const base: MoreRows = extra ?? { key: searchKey, items: [], lastPageFull: true, loading: false, failed: false };
    setMore({ ...base, loading: true, failed: false });
    try {
      const page = await searchMedicines({ ...searchParams, limit: PAGE, offset: search.data.results.length + base.items.length });
      setMore({ key: searchKey, items: [...base.items, ...page.results], lastPageFull: page.results.length >= PAGE, loading: false, failed: false });
    } catch {
      setMore({ ...base, loading: false, failed: true });
    }
  };

  // ── GET /pharmacies: opening hours and review counts, which search rows do not carry ─
  const dutyOnly = !q && filters.garde;
  const loadDirectory = useCallback(
    (signal: AbortSignal) => listPharmacies({ lat: origin.lat, lng: origin.lng, on_duty: dutyOnly || undefined, limit: 200 }, signal),
    [origin.lat, origin.lng, dutyOnly],
  );
  const directory = useApi(loadDirectory);
  const directoryData = directory.status === "ready" ? directory.data : null;
  const directoryList = useMemo<PublicPharmacy[]>(() => directoryData ?? [], [directoryData]);
  const directoryById = useMemo(() => new Map(directoryList.map((p) => [p.id, p])), [directoryList]);

  const response = search.status === "ready" ? search.data : null;
  const matches: MatchedMedicine[] = response?.matched_medicines ?? [];
  const med: MatchedMedicine | undefined = matches.find((m) => m.id === pickedId) ?? matches[0];
  const usedEquivalents = response?.used_equivalents ?? false;

  // Every row for the chosen medicine (or for its generics), before the "open now" filter.
  const all: SearchResultItem[] = useMemo(() => {
    if (!response || !med) return [];
    const rows = [...response.results, ...(extra?.items ?? [])];
    return usedEquivalents ? rows : rows.filter((r) => r.medicine_id === med.id);
  }, [response, med, extra, usedEquivalents]);
  const stockedCount = all.filter(hasStock).length;

  const openNow = (p: PublicPharmacy) => nowMs === null || p.is_on_duty_now || isOpenAt(p.opening_hours, nowMs) !== false;

  const rows: ResultRowData[] = useMemo(() => {
    if (q) {
      return all
        .map((r) => ({ pharmacy: directoryById.get(r.pharmacy_id) ?? pharmacyOf(r), distanceMeters: r.distance_meters, stock: r }))
        .filter((r) => !filters.open || openNow(r.pharmacy));
    }
    return directoryList.filter((p) => !filters.open || openNow(p)).map((p) => ({ pharmacy: p, distanceMeters: p.distance_m ?? null }));
  }, [q, all, directoryById, directoryList, filters.open, nowMs]); // eslint-disable-line react-hooks/exhaustive-deps

  const points: MapPoint[] = rows
    .filter((r) => r.pharmacy.location)
    .map((r) => ({
      id: r.pharmacy.id,
      name: r.pharmacy.name,
      lat: r.pharmacy.location!.lat,
      lng: r.pharmacy.location!.lng,
      status: r.stock ? pinStatus(r.stock.stock_status) : "none",
      onDuty: r.pharmacy.is_on_duty_now,
    }));

  // Generics somebody has in stock, with how many pharmacies each (only when the server fell back to them).
  const alternatives = useMemo(() => {
    if (!usedEquivalents) return [];
    const byMedicine = new Map<string, { item: SearchResultItem; count: number }>();
    for (const r of all) {
      if (!hasStock(r)) continue;
      const entry = byMedicine.get(r.medicine_id);
      if (entry) entry.count += 1;
      else byMedicine.set(r.medicine_id, { item: r, count: 1 });
    }
    return [...byMedicine.values()];
  }, [all, usedEquivalents]);

  const locate = () => {
    if (!("geolocation" in navigator)) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setOrigin({ lat: pos.coords.latitude, lng: pos.coords.longitude, mine: true });
        setLocating(false);
      },
      () => setLocating(false),
      { timeout: 8000 },
    );
  };

  const priceSpan = med ? fmtPriceRange(minOf(all.map((r) => r.min_price_dzd)), maxOf(all.map((r) => r.max_price_dzd))) : "";
  const loading = q ? search.status === "loading" || search.status === "idle" : directory.status === "loading";
  const failed = q ? (search.status === "error" ? search : null) : directory.status === "error" ? directory : null;
  const totalPharmacies = directory.status === "ready" ? directory.data.length : all.length;

  return (
    <>
      <section className="dusk-band">
        <div className="mx-auto max-w-6xl px-4 pt-28 pb-10 sm:px-6">
          <form
            role="search"
            aria-label={t("search.label")}
            onSubmit={(e) => {
              e.preventDefault();
              setPickedId(null);
              sync(filters, draft.trim());
            }}
            className="night-card flex items-center gap-3 rounded-2xl p-1.5 ps-4 focus-within:ring-2 focus-within:ring-dusk-mint"
          >
            <Search className="size-5 text-dusk-muted" aria-hidden />
            <label htmlFor="q" className="sr-only">{t("search.label")}</label>
            <input
              id="q"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={t("search.placeholder")}
              autoComplete="off"
              spellCheck={false}
              maxLength={200}
              className="h-11 min-w-0 flex-1 bg-transparent text-lg text-dusk-ink outline-none placeholder:text-dusk-muted"
            />
            <button type="submit" className="h-11 rounded-xl bg-dusk-mint px-5 font-semibold text-[#06241f] transition-colors duration-150 hover:bg-white">
              {t("search.button")}
            </button>
          </form>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Toggle on={filters.stocked} disabled={!q} onClick={() => sync({ ...filters, stocked: !filters.stocked })}>{t("search.stocked")}</Toggle>
            <Toggle on={filters.open} onClick={() => sync({ ...filters, open: !filters.open })}>{t("search.open")}</Toggle>
            <Toggle on={filters.garde} night onClick={() => sync({ ...filters, garde: !filters.garde })}>{t("search.garde")}</Toggle>
            <Toggle on={filters.chifa} disabled={!q} onClick={() => sync({ ...filters, chifa: !filters.chifa })}>{t("search.chifa")}</Toggle>
            <button
              type="button"
              onClick={locate}
              className="ms-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-dusk-muted transition-colors duration-150 hover:text-dusk-ink"
            >
              {locating ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <LocateFixed className="size-4" aria-hidden />}
              {t("search.distances", { place: origin.mine ? t("search.yourLocation") : t("search.center") })}
            </button>
          </div>

          {med && (
            <header className="mt-10 flex flex-wrap items-end gap-x-6 gap-y-3">
              <div>
                <h1 className="font-display text-4xl font-semibold tracking-tight">
                  {medName(med)} <span className="text-dusk-muted">{strengthText(med.strength)}</span>
                </h1>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-dusk-muted">
                  <span>{dciText(med)}</span>
                  {med.dosage_form && <span>· {formText(med.dosage_form)}</span>}
                  {priceSpan && <bdi>· {priceSpan}</bdi>}
                  {med.is_prescription_only && <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-xs font-medium text-dusk-ink">{t("common.prescription")}</span>}
                  {med.chifa_reimbursable && <ChifaBadge />}
                </p>
              </div>
              {!usedEquivalents && (
                <p className={`font-mono text-sm nums sm:ms-auto ${stockedCount ? "text-dusk-mint" : "text-dusk-coral"}`} aria-live="polite">
                  {t("search.have", { n: stockedCount, total: totalPharmacies })}
                </p>
              )}
              {matches.length > 1 && (
                <div className="flex w-full flex-wrap items-center gap-2 text-sm">
                  <span className="text-dusk-muted">{t("search.also")}</span>
                  {matches.filter((m) => m.id !== med.id).slice(0, 5).map((m) => (
                    <button key={m.id} type="button" onClick={() => setPickedId(m.id)} className="rounded-full px-3 py-1 ring-1 ring-white/15 hover:bg-white/10">
                      {medLabel(m)}
                    </button>
                  ))}
                </div>
              )}
            </header>
          )}
          {!q && (
            <h1 className="mt-10 font-display text-4xl font-semibold tracking-tight">
              {filters.garde ? t("search.allGarde") : t("search.all")}
            </h1>
          )}
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 pt-8 pb-24 sm:px-6">
        {failed ? (
          <ErrorPanel error={failed.error} onRetry={failed.reload} />
        ) : q && response && !med ? (
          <NoMatch q={q} />
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
            <div>
              <RefillBanner />
              {q && directory.status === "error" && (
                <p role="status" className="mb-4 rounded-xl bg-amber-soft px-4 py-3 text-sm text-amber-ink">
                  {t("search.hoursUnavailable")}
                </p>
              )}
              {med && (usedEquivalents || stockedCount === 0) && <Equivalents med={med} alternatives={alternatives} usedEquivalents={usedEquivalents} />}
              {med && stockedCount > 0 && stockedCount <= 2 && !usedEquivalents && (
                <div className="mb-6 rounded-card bg-amber-soft p-5">
                  <p className="font-semibold text-amber-ink">
                    {stockedCount === 1 ? t("search.hard1", { name: medName(med) }) : t("search.hardN", { n: stockedCount, name: medName(med) })}
                  </p>
                  <p className="mt-1 text-sm text-ink">{t("search.hardHelp")}</p>
                  <NotifyMe medicine={med} scarce />
                </div>
              )}
              {loading ? (
                <Skeleton variant="list" count={5} />
              ) : rows.length ? (
                <>
                  <ul className="surface divide-y divide-line/70 rounded-card p-1.5">
                    {rows.map((r) => (
                      <ResultRow
                        key={`${r.pharmacy.id}:${r.stock?.medicine_id ?? ""}`}
                        row={r}
                        open={nowMs === null ? null : isOpenAt(r.pharmacy.opening_hours, nowMs)}
                        highlighted={hovered === r.pharmacy.id}
                        onHover={setHovered}
                      />
                    ))}
                  </ul>
                  {q && hasMore && (
                    <div className="mt-4 text-center">
                      <button
                        type="button"
                        onClick={loadMore}
                        disabled={extra?.loading}
                        className="inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-medium ring-1 ring-line hover:bg-surface disabled:opacity-60"
                      >
                        {extra?.loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
                        {t("search.loadMore")}
                      </button>
                      {extra?.failed && (
                        <p role="alert" className="mt-2 text-sm text-danger">
                          {t("common.genericError")}
                        </p>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-card border border-dashed border-line px-6 py-14 text-center">
                  <p className="font-semibold">{med && !all.length && !filters.stocked && !filters.garde && !filters.chifa ? t("search.nobodyCarries", { name: medName(med) }) : t("search.noFit")}</p>
                  {(filters.stocked || filters.open || filters.garde || filters.chifa) && (
                    <button type="button" onClick={() => sync({ stocked: false, open: false, garde: false, chifa: false })} className="mt-3 text-sm font-medium text-green underline underline-offset-4">
                      {t("search.clear")}
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="order-first h-72 overflow-hidden rounded-card bg-paper-2 ring-1 ring-line lg:sticky lg:top-24 lg:order-none lg:h-[calc(100vh-8rem)]">
              <PharmacyMap points={points} origin={origin} highlighted={hovered} onSelect={(id) => router.push(`/pharmacy/${id}`)} youLabel={origin.mine ? t("search.yourLocation") : t("search.center")} />
            </div>
          </div>
        )}
      </div>
    </>
  );
}

const minOf = (xs: (number | null)[]) => xs.reduce<number | null>((m, x) => (x === null ? m : m === null ? x : Math.min(m, x)), null);
const maxOf = (xs: (number | null)[]) => xs.reduce<number | null>((m, x) => (x === null ? m : m === null ? x : Math.max(m, x)), null);

function Toggle({ on, night, disabled, onClick, children }: { on: boolean; night?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  const active = night ? "bg-dusk-mint text-[#06241f] ring-dusk-mint" : "bg-dusk-ink text-dusk ring-dusk-ink";
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${
        on ? active : "text-dusk-ink ring-white/15 hover:ring-white/40"
      }`}
    >
      {children}
    </button>
  );
}

/* Nobody has it. When the server found exact generics (medicine_equivalents) that somebody has in stock, offer them. */
function Equivalents({
  med,
  alternatives,
  usedEquivalents,
}: {
  med: MatchedMedicine;
  alternatives: { item: SearchResultItem; count: number }[];
  usedEquivalents: boolean;
}) {
  const { t } = useT();
  return (
    <div className="mb-6 rounded-card bg-amber-soft p-5">
      <p className="font-semibold text-amber-ink">{t("search.nobody", { name: medName(med) })}</p>
      {usedEquivalents && alternatives.length ? (
        <>
          <p className="mt-1 text-sm text-ink">{t("search.sameDci", { dci: dciText(med) })}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {alternatives.map(({ item, count }) => (
              <Link key={item.medicine_id} href={`/search?q=${encodeURIComponent(medName(item))}`} className="rounded-full bg-surface px-3 py-1.5 text-sm ring-1 ring-line hover:ring-ink/30">
                {medLabel(item)} <span className="font-mono text-xs text-green">· {t("search.nPharmacies", { n: count })}</span>
              </Link>
            ))}
          </div>
        </>
      ) : (
        <p className="mt-1 text-sm text-ink">{t("search.callBelow")}</p>
      )}
      <NotifyMe medicine={med} />
    </div>
  );
}

function NoMatch({ q }: { q: string }) {
  const { t } = useT();
  return (
    <div className="mt-16 flex flex-col items-center text-center">
      <SearchX className="size-10 text-muted" aria-hidden />
      <h1 className="mt-4 font-display text-3xl font-semibold tracking-tight">{t("search.noMatch", { q })}</h1>
      <p className="mt-2 max-w-[44ch] text-muted">{t("search.noMatchHelp")}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2 text-sm">
        {["Paracetamol", "Doliprane", "Ventoline", "Amoxicilline"].map((s) => (
          <Link key={s} href={`/search?q=${s}`} className="rounded-full px-3 py-1.5 ring-1 ring-line hover:bg-surface">
            {s}
          </Link>
        ))}
      </div>
    </div>
  );
}
