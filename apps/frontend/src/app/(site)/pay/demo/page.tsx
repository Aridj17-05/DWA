import type { Metadata } from "next";
import { DemoPay } from "@/components/demo-pay";

export const metadata: Metadata = { title: "Test payment", robots: { index: false } };

/*
 * Where the API's demo payment provider sends the patient when it has no
 * Chargily key (see DemoProvider in apps/backend/src/payments/chargily.ts).
 * With a real key the API never sends anyone here, and POST /payments/:id/demo-settle
 * answers 404, so nothing can be paid from this page.
 */
export default async function DemoPayPage({ searchParams }: PageProps<"/pay/demo">) {
  const sp = await searchParams;
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  return <DemoPay reservationId={get("reservation_id")} paymentId={get("payment_id")} />;
}
