/** Calendar-day helpers for the delivery report: date-range checks, sprint overlap, durations, and blocked days. */

import type { DeliveryChangelogItem } from "./types";
import { normalizeStatus } from "./statuses";

export const DAY_MS = 86_400_000;

/**
 * Inclusive calendar-day bounds for a yyyy-MM-dd range, in UTC.
 * @param day - Date-only string.
 * @param bound - Start of that day, or end of that day.
 */
export const dayBoundMs = (day: string, bound: "start" | "end"): number =>
  Date.parse(bound === "start" ? `${day}T00:00:00.000Z` : `${day}T23:59:59.999Z`);

/**
 * Whether an instant falls inside the inclusive date range.
 * @param iso - Timestamp.
 * @param from - Range start, yyyy-MM-dd.
 * @param to - Range end, yyyy-MM-dd.
 */
export const instantInRange = (iso: string | null | undefined, from: string, to: string): boolean => {
  if (!iso) return false;
  const value = Date.parse(iso);
  if (!Number.isFinite(value)) return false;
  return value >= dayBoundMs(from, "start") && value <= dayBoundMs(to, "end");
};

/**
 * Whether a sprint window overlaps the report range. Missing dates do not match.
 * @param start - Sprint start.
 * @param end - Sprint end.
 * @param from - Range start, yyyy-MM-dd.
 * @param to - Range end, yyyy-MM-dd.
 */
export const sprintWindowOverlaps = (
  start: string | null,
  end: string | null,
  from: string,
  to: string,
): boolean => {
  const startMs = start ? Date.parse(start) : end ? Date.parse(end) : Number.NaN;
  const endMs = end ? Date.parse(end) : start ? Date.parse(start) : Number.NaN;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return false;
  return startMs <= dayBoundMs(to, "end") && endMs >= dayBoundMs(from, "start");
};

/**
 * Elapsed calendar days between two timestamps. Same moment is 0. Unknown or reversed is null.
 * @param startIso - Start timestamp.
 * @param endIso - End timestamp.
 */
export const calendarDaysBetween = (startIso: string | null, endIso: string | null): number | null => {
  if (!startIso || !endIso) return null;
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.round((end - start) / DAY_MS);
};

/**
 * Calendar days spent in Blocked, from status changelog intervals.
 * Returns null when Blocked never appears. Does not invent a duration.
 * @param changelog - Status transitions, oldest or newest.
 * @param currentStatus - Status Jira holds now.
 * @param nowIso - Clock used when the issue is still blocked.
 */
export const blockedCalendarDays = (
  changelog: DeliveryChangelogItem[],
  currentStatus: string,
  nowIso: string,
): number | null => {
  const events = changelog
    .filter((item) => item.toStatus && item.created)
    .slice()
    .sort((left, right) => Date.parse(left.created) - Date.parse(right.created));
  let totalMs = 0;
  let sawBlocked = false;
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (!event || normalizeStatus(event.toStatus) !== "blocked") continue;
    const next = events[index + 1]?.created;
    const end = next ?? (normalizeStatus(currentStatus) === "blocked" ? nowIso : null);
    const start = Date.parse(event.created);
    const endMs = end ? Date.parse(end) : Number.NaN;
    if (!Number.isFinite(start) || !Number.isFinite(endMs) || endMs < start) continue;
    totalMs += endMs - start;
    sawBlocked = true;
  }
  if (!sawBlocked) return null;
  return Math.round(totalMs / DAY_MS);
};

/**
 * The calendar day after a yyyy-MM-dd date. Used as an exclusive end so the end date itself is included.
 * @param day - Inclusive end date.
 */
export const dayAfter = (day: string): string => {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
};
