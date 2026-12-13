"use client";

import { useT } from "@/lib/locale";

type SkeletonProps = {
  variant: "row" | "card" | "list";
  count?: number;
  className?: string;
};

const bar = "block rounded bg-line/80";

/*
 * Grey placeholders while data loads. "row" fits a table row, "card" a panel,
 * "list" a stacked list item. Screen readers hear "Loading…" once.
 */
export function Skeleton({ variant, count = 1, className = "" }: SkeletonProps) {
  const { t } = useT();
  const items = Array.from({ length: Math.max(1, Math.floor(count)) }, (_, i) => i);

  return (
    <div role="status" aria-busy="true" className={`motion-safe:animate-pulse ${className}`}>
      <span className="sr-only">{t("common.loading")}</span>
      <div aria-hidden className={variant === "row" ? "divide-y divide-line/70" : "space-y-3"}>
        {items.map((i) =>
          variant === "row" ? (
            <div key={i} className="flex items-center gap-6 px-5 py-4">
              <span className="flex-1 space-y-2">
                <span className={`${bar} h-3.5 w-2/5`} />
                <span className={`${bar} h-3 w-1/4`} />
              </span>
              <span className={`${bar} h-9 w-28`} />
              <span className={`${bar} h-6 w-20 rounded-full`} />
              <span className={`${bar} h-3 w-24`} />
            </div>
          ) : variant === "card" ? (
            <div key={i} className="surface rounded-card p-5">
              <span className={`${bar} h-4 w-1/3`} />
              <span className={`${bar} mt-4 h-3 w-full`} />
              <span className={`${bar} mt-2 h-3 w-4/5`} />
            </div>
          ) : (
            <div key={i} className="flex items-center gap-3 rounded-xl bg-surface p-4 ring-1 ring-line">
              <span className={`${bar} size-9 shrink-0 rounded-full`} />
              <span className="flex-1 space-y-2">
                <span className={`${bar} h-3.5 w-1/2`} />
                <span className={`${bar} h-3 w-1/3`} />
              </span>
            </div>
          ),
        )}
      </div>
    </div>
  );
}
