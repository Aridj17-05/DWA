"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { TrendingUp } from "lucide-react";
import { apiErrorKey, getUnmetDemand, isAuthError, type StockBatch, type UnmetDemandRow } from "@/lib/api";
import { titleCase } from "@/lib/format";
import { useT } from "@/lib/locale";
import { ErrorPanel, Skeleton } from "../states";

/** Medicines listed in the panel. */
const SHOWN = 5;
/** Rows read for the total; the API gives 200 at most. */
const READ = 200;

type Load = { status: "loading" } | { status: "error"; error: unknown } | { status: "ready"; rows: UnmetDemandRow[] };

/*
 * Missed demand (GET /analytics/demand, built on v_unmet_demand): medicines
 * people in this wilaya searched for over the last 30 days without finding
 * them in stock. Anonymous: counts only. "You have" comes from this pharmacy's
 * own stock list, as the stock manager loaded it from the server.
 */
export function DemandPanel({ pharmacy, stock }: { pharmacy: { wilaya: string }; stock: StockBatch[] | null }) {
  const { t } = useT();
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getUnmetDemand({ wilaya: pharmacy.wilaya, limit: READ }, controller.signal).then(
      (rows) => setLoad({ status: "ready", rows }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (isAuthError(error)) return router.replace("/login");
        setLoad({ status: "error", error });
      },
    );
    return () => controller.abort();
  }, [pharmacy.wilaya, attempt, router]);

  // Boxes this pharmacy can still sell, per medicine (expired batches don't count).
  const here = new Map<string, number>();
  for (const s of stock ?? []) if (!s.is_expired) here.set(s.medicine_id, (here.get(s.medicine_id) ?? 0) + s.available_quantity);

  const all = load.status === "ready" ? load.rows : [];
  const total = all.reduce((sum, r) => sum + r.search_count, 0);
  // Searches that matched no catalogue medicine count in the total but can't be listed.
  const rows = all.filter((r): r is UnmetDemandRow & { medicine_id: string } => r.medicine_id !== null).slice(0, SHOWN);

  return (
    <section className="surface mt-6 rounded-card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
          <TrendingUp className="size-4 text-green" aria-hidden /> {t("demand.title")}
        </h2>
        <span className="ms-auto font-mono text-xs text-muted">{t("demand.scope", { wilaya: pharmacy.wilaya })}</span>
      </div>

      {load.status === "loading" ? (
        <Skeleton variant="list" count={3} className="mt-4" />
      ) : load.status === "error" ? (
        apiErrorKey(load.error) === "forbidden" ? (
          <p role="alert" className="mt-4 rounded-xl bg-paper px-4 py-6 text-center text-sm">
            {t("common.forbidden")}
          </p>
        ) : (
          <ErrorPanel
            error={load.error}
            onRetry={() => {
              setLoad({ status: "loading" });
              setAttempt((n) => n + 1);
            }}
          />
        )
      ) : all.length === 0 ? (
        <p className="mt-4 rounded-xl bg-paper px-4 py-6 text-center text-sm text-muted">{t("demand.none")}</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-muted">{t("demand.total", { n: total })}</p>
          {rows.length > 0 && <ul className="mt-4 divide-y divide-line/70">
            {rows.map((r) => {
              const have = here.get(r.medicine_id) ?? 0;
              return (
                <li key={r.medicine_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
                  <span className="min-w-0 flex-1 font-medium">{titleCase(r.commercial_name ?? "")}</span>
                  <span className="font-mono text-xs nums">{t("demand.searches", { n: r.search_count })}</span>
                  {stock !== null && <span className={`text-xs ${have > 0 ? "text-green" : "text-muted"}`}>{have > 0 ? t("demand.youHave", { n: have }) : t("demand.youDont")}</span>}
                </li>
              );
            })}
          </ul>}
        </>
      )}
    </section>
  );
}
