import { Skeleton } from "@/components/states";

/* Shown while a page of the site is being prepared, before its own loading state takes over. */
export default function SiteLoading() {
  return (
    <section className="mx-auto max-w-4xl px-4 pt-32 pb-24 sm:px-6">
      <Skeleton variant="card" count={2} />
    </section>
  );
}
