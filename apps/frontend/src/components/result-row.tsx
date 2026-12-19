"use client";

import Link from "next/link";
import { Phone, ChevronRight } from "lucide-react";
import type { PublicPharmacy, SearchResultItem } from "@/lib/api/types";
import { MAX_BOXES } from "@/lib/constants";
import { fmtKm, fmtPriceRange, medLabel } from "@/lib/format";
import { useT } from "@/lib/locale";
import { RatingBadge } from "./pharmacy-meta";
import { ReserveDialog } from "./reserve-dialog";
import { StatusBadge, OpenBadge } from "./status";

export type ResultRowData = {
  pharmacy: PublicPharmacy;
  distanceMeters: number | null;
  /** The medicine at this pharmacy (one row of GET /search). */
  stock?: SearchResultItem;
};

/** Most boxes one reservation can hold, from what the search says is available. */
export const reservableOf = (stock: SearchResultItem) => Math.min(Math.max(stock.total_available, 0), MAX_BOXES);

export function ResultRow({
  row,
  open,
  highlighted = false,
  onHover,
}: {
  row: ResultRowData;
  open: boolean | null;
  highlighted?: boolean;
  onHover?: (id: string | null) => void;
}) {
  const { t } = useT();
  const { pharmacy: p, stock } = row;
  const dim = stock?.stock_status === "out_of_stock";
  const reservable = stock ? reservableOf(stock) : 0;
  const canReserve = reservable > 0;
  const price = stock ? fmtPriceRange(stock.min_price_dzd, stock.max_price_dzd) : "";
  return (
    <li
      onMouseEnter={() => onHover?.(p.id)}
      onMouseLeave={() => onHover?.(null)}
      className={`group relative grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 rounded-xl px-4 py-4 transition-colors duration-150 sm:grid-cols-[1fr_auto_auto] ${
        highlighted ? "bg-green-soft/60" : "hover:bg-paper"
      }`}
    >
      <div className={`min-w-0 ${dim ? "opacity-60" : ""}`}>
        <Link href={`/pharmacy/${p.id}`} className="font-semibold after:absolute after:inset-0 after:content-['']">
          {p.name}
        </Link>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-muted">
          <span>{p.commune}</span>
          {row.distanceMeters !== null && (
            <>
              <span aria-hidden>·</span>
              <span className="font-mono text-xs nums">{fmtKm(row.distanceMeters)}</span>
            </>
          )}
          {(p.is_on_duty_now || open !== null) && <span aria-hidden>·</span>}
          <OpenBadge open={open} onDuty={p.is_on_duty_now} />
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <RatingBadge avg={p.rating_avg} count={p.rating_count} />
          {price && <span className="font-mono text-xs text-muted nums">{price}</span>}
        </p>
        {stock?.is_equivalent && <p className="mt-1 text-xs text-muted">{t("search.equivalentRow", { name: medLabel(stock) })}</p>}
      </div>

      {stock ? (
        <div className="flex flex-col items-end gap-1 sm:items-start">
          <StatusBadge status={stock.stock_status} qty={stock.total_available} />
        </div>
      ) : (
        <span className="hidden sm:block" />
      )}

      <div className="relative z-10 col-span-2 flex items-center gap-2 sm:col-span-1">
        {stock && <ReserveDialog pharmacy={p} medicine={{ id: stock.medicine_id, commercial_name: stock.commercial_name, strength: stock.strength, is_prescription_only: stock.is_prescription_only }} available={reservable} priceDzd={stock.min_price_dzd} />}
        {p.phone && (
          <a
            href={`tel:${p.phone.replace(/\s/g, "")}`}
            className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium ring-1 ring-line transition-colors duration-150 hover:bg-surface"
            aria-label={t("row.call", { name: p.name })}
          >
            <Phone className="size-3.5" aria-hidden />
            {/* With a Reserve button next to it, the call button shrinks to its icon so the name keeps its room. */}
            <span className={`font-mono text-xs nums ${canReserve ? "sr-only" : ""}`} dir="ltr">
              {p.phone.replace(/^\+213\s?/, "0")}
            </span>
          </a>
        )}
        <ChevronRight className="hidden size-4 text-muted transition-transform duration-150 group-hover:translate-x-0.5 sm:block rtl:rotate-180 rtl:group-hover:-translate-x-0.5" aria-hidden />
      </div>
    </li>
  );
}
