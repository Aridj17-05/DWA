/*
 * Opening hours. The API sends them as { mon_fri: "08:00-20:00", sat: "closed", ... }
 * and has no "open now" filter, so the pages work it out here, in Algiers time.
 */

import type { OpeningHours } from "./api/types";

// Time in Algiers (UTC+1, no daylight saving)
const ALGIERS_OFFSET = 3_600_000;
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export function algiersClock(now: number) {
  const d = new Date(now + ALGIERS_OFFSET);
  return { day: DAYS[d.getUTCDay()], minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

/** "08:00-20:00" → [480, 1200]; "closed" → null; anything else → undefined (unknown). */
function parseRange(v: string | undefined): [number, number] | null | undefined {
  if (v === undefined) return undefined;
  if (v.trim().toLowerCase() === "closed") return null;
  const m = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(v.trim());
  if (!m) return undefined;
  return [Number(m[1]) * 60 + Number(m[2]), Number(m[3]) * 60 + Number(m[4])];
}

/** Hours for one weekday: a per-day key wins, then mon_fri for Monday to Friday. */
export function hoursFor(h: OpeningHours, day: (typeof DAYS)[number]): [number, number] | null | undefined {
  const own = parseRange(h[day]);
  if (own !== undefined) return own;
  if (day !== "sat" && day !== "sun") return parseRange(h.mon_fri);
  return undefined;
}

/** true or false, or null when the hours are missing or can't be read. */
export function isOpenAt(h: OpeningHours, now: number): boolean | null {
  const { day, minutes } = algiersClock(now);
  const r = hoursFor(h, day);
  if (r === undefined) return null;
  if (r === null) return false;
  const [from, to] = r;
  return to > from ? minutes >= from && minutes < to : minutes >= from || minutes < to; // past midnight
}

export function isAlwaysOpen(h: OpeningHours) {
  return DAYS.every((d) => {
    const r = hoursFor(h, d);
    return !!r && r[0] === 0 && r[1] >= 1440;
  });
}
