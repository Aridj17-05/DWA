import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PharmacyDetail } from "@/components/pharmacy-detail";
import { isUuid } from "@/lib/uuid";

// Pharmacies come from the API, so the page is rendered on demand and the
// pharmacy is loaded in the browser (the title stays generic for that reason).
export const metadata: Metadata = { title: "Pharmacy" };

export default async function PharmacyPage({ params }: PageProps<"/pharmacy/[id]">) {
  const { id } = await params;
  // Ids are UUIDs: anything else is a real 404. (Whether a UUID exists is known only to the API.)
  if (!isUuid(id)) notFound();
  return <PharmacyDetail id={id} />;
}
