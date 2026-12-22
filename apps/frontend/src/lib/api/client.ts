/*
 * One place where the frontend talks to the backend API.
 *
 * - The base URL comes from NEXT_PUBLIC_API_URL (default http://localhost:4000).
 *   It may be a path on this site, such as "/api": next.config.ts then forwards
 *   those requests to the API (API_PROXY_TARGET), so the session cookie belongs
 *   to the site's own domain. That is how it is deployed (docs/DEPLOY.md).
 * - Cookies are always sent (credentials: "include"), because pharmacist sign-in
 *   uses the httpOnly cookie "dwa_session".
 * - A failed call throws an ApiError, so pages can show the same messages
 *   whatever the endpoint.
 *
 * Usage:
 *   const results = await apiGet<SearchResponse>("/search", { q: "doliprane", limit: 20 });
 *   const reservation = await apiPost<Reservation>("/reservations", { pharmacy_id, medicine_id, ... });
 */

import { ApiError, type ApiErrorCode } from "./errors";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/+$/, "");

/** Query string values. undefined, null and "" are left out. */
export type ApiQuery = Record<string, string | number | boolean | null | undefined>;

export type ApiOptions = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  query?: ApiQuery;
  /** Sent as JSON. */
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
};

function buildUrl(path: string, query?: ApiQuery) {
  // A relative base ("/api") is resolved against this page. All calls run in the browser.
  const url = new URL(API_URL + (path.startsWith("/") ? path : `/${path}`), typeof window === "undefined" ? "http://localhost" : window.location.origin);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === "") continue;
    url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/** The code to use when the server did not send one of its own. */
function codeFromStatus(status: number): ApiErrorCode {
  if (status === 400) return "validation_failed";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 413) return "too_large";
  if (status >= 500) return "internal";
  return "unknown";
}

async function readError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as { error?: unknown; message?: unknown };
    const code = typeof body.error === "string" ? (body.error as ApiErrorCode) : codeFromStatus(res.status);
    return new ApiError(res.status, code, typeof body.message === "string" ? body.message : undefined);
  } catch {
    // The answer was not JSON (a proxy error page, for example).
    return new ApiError(res.status, codeFromStatus(res.status));
  }
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const { method = "GET", query, body, headers, signal } = options;

  let res: Response;
  try {
    res = await fetch(buildUrl(path, query), {
      method,
      credentials: "include",
      headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (e) {
    // A request the page cancelled itself is not an error to show.
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError(0, "network_error", "The server could not be reached");
  }

  if (!res.ok) throw await readError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const apiGet = <T>(path: string, query?: ApiQuery, signal?: AbortSignal) => api<T>(path, { query, signal });
export const apiPost = <T>(path: string, body?: unknown) => api<T>(path, { method: "POST", body });
export const apiPatch = <T>(path: string, body?: unknown) => api<T>(path, { method: "PATCH", body });
export const apiDelete = <T>(path: string, body?: unknown) => api<T>(path, { method: "DELETE", body });