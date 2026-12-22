"use client";

import { ErrorPanel } from "@/components/states";

/*
 * Catches an unexpected crash while drawing any page in the site (the nav and
 * footer stay). Expected failures, like the API being down, are handled inside
 * each page; this is the last net so a visitor never sees a blank screen.
 */
export default function SiteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="mx-auto max-w-xl px-4 py-32 sm:px-6">
      <ErrorPanel error={error} onRetry={reset} />
    </section>
  );
}
