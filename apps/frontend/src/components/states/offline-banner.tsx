"use client";

import { useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";
import { makeT, type Locale } from "@/lib/i18n";

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/*
 * Shown while the browser reports no connection, hidden as soon as it comes
 * back (the "online"/"offline" events, no polling). The server and the first
 * client render both assume "online", so hydration always matches.
 *
 * Mounted once, in the root layout, which passes the locale (the per-page
 * LocaleProvider sits below it).
 */
export function OfflineBanner({ locale }: { locale: Locale }) {
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  const t = makeT(locale);

  // The live region stays in the page so screen readers announce the change.
  return (
    <div role="status" aria-live="polite" aria-label={t("common.offlineLabel")} className="pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex justify-center">
      {!online && (
        <p className="pointer-events-auto flex items-center gap-2 rounded-xl bg-ink px-4 py-3 text-sm text-paper shadow-lg">
          <WifiOff className="size-4 shrink-0" aria-hidden />
          {t("common.offline")}
        </p>
      )}
    </div>
  );
}
