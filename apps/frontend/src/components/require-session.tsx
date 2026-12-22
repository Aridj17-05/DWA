"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { apiErrorKey, getMe, isAuthError, type Session } from "@/lib/api";
import { useT } from "@/lib/locale";

/*
 * Renders children only for a signed-in pharmacist; everyone else goes to /login.
 * The session comes from GET /auth/me (the httpOnly cookie "dwa_session"), never
 * from browser storage. This is only the page-level guard: the backend still
 * authorises every pharmacist request itself, and src/proxy.ts sends visitors
 * without a cookie to /login before the page is even served.
 *
 * refresh (the second argument) reloads the session in place, for example after
 * the pharmacist edits their pharmacy, without the loading screen.
 *
 * 401: signed out or expired, go to /login. Any other failure (server down,
 * 500) is not "signed out", so show a retry instead of kicking the person out.
 */
export function RequireSession({ children }: { children: (session: Session, refresh: () => void) => ReactNode }) {
  const router = useRouter();
  const { t } = useT();
  const [session, setSession] = useState<Session | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getMe(controller.signal)
      .then((me) => {
        setFailed(null);
        setSession(me);
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        if (isAuthError(e)) return router.replace("/login");
        setFailed(apiErrorKey(e));
      });
    return () => controller.abort();
  }, [router, attempt]);

  const retry = useCallback(() => {
    setFailed(null);
    setAttempt((n) => n + 1);
  }, []);

  if (session) return children(session, retry);

  if (failed) {
    return (
      <div className="grid min-h-dvh place-items-center bg-paper px-6 text-center">
        <div role="alert">
          <p className="font-display text-xl font-semibold">{t(failed === "network_error" ? "common.networkError" : "common.genericError")}</p>
          <button type="button" onClick={retry} className="mt-4 text-sm font-medium text-green underline underline-offset-4">
            {t("common.retry")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid min-h-dvh place-items-center bg-paper">
      <Loader2 className="size-6 animate-spin text-muted" aria-hidden />
    </div>
  );
}
