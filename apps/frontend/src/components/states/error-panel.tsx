"use client";

import { apiErrorKey } from "@/lib/api";
import { useT } from "@/lib/locale";

type ErrorPanelProps = {
  error: unknown;
  onRetry: () => void;
};

/*
 * A failed load, with a retry. Same rule as RequireSession: "could not reach
 * the server" gets its own message, everything else the generic one. The
 * server's own message is never shown (it can hold internal details).
 */
export function ErrorPanel({ error, onRetry }: ErrorPanelProps) {
  const { t } = useT();
  const network = apiErrorKey(error) === "network_error";

  return (
    <div role="alert" className="px-6 py-12 text-center">
      <p className="font-display text-lg font-semibold">{t(network ? "common.networkError" : "common.genericError")}</p>
      <button type="button" onClick={onRetry} className="mt-4 text-sm font-medium text-green underline underline-offset-4">
        {t("common.retry")}
      </button>
    </div>
  );
}
