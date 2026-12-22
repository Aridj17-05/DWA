"use client";

import { RequireSession } from "../require-session";
import { StockManager } from "./stock-manager";

/* Client boundary for the pharmacist side. The session comes from GET /auth/me (httpOnly cookie). */
export function Dashboard() {
  return <RequireSession>{(session, refresh) => <StockManager session={session} onSessionChange={refresh} />}</RequireSession>;
}
