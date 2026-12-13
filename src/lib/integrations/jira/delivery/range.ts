/** Report date range: preset resolution and the board sprints that overlap the range. */

import type { DeliveryBoardSprint, DeliveryPreset } from "./types";
import { DAY_MS, sprintWindowOverlaps } from "./dates";

/**
 * Sprints whose dates overlap the report range.
 * @param sprints - Board sprints.
 * @param from - Range start.
 * @param to - Range end.
 */
export const sprintsOverlappingRange = (
  sprints: DeliveryBoardSprint[],
  from: string,
  to: string,
): DeliveryBoardSprint[] =>
  sprints.filter((sprint) => sprintWindowOverlaps(sprint.startDate, sprint.endDate, from, to));

const shiftMonths = (now: Date, months: number): string => {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  next.setUTCMonth(next.getUTCMonth() - months);
  return next.toISOString().slice(0, 10);
};

const dayKey = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  return match?.[1] ?? null;
};

/**
 * Resolve a preset to an inclusive yyyy-MM-dd range.
 * @param preset - Chosen preset.
 * @param now - Clock.
 * @param customFrom - Custom start, when preset is custom.
 * @param customTo - Custom end, when preset is custom.
 */
export const resolveDeliveryRange = (
  preset: DeliveryPreset,
  now: Date,
  customFrom: string | null,
  customTo: string | null,
): { from: string; to: string } | { error: string } => {
  if (preset === "custom") {
    const from = dayKey(customFrom);
    const to = dayKey(customTo);
    if (!from || !to) return { error: "Choose a start date and an end date." };
    if (from > to) return { error: "The start date has to be on or before the end date." };
    const spanDays = Math.round((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY_MS);
    if (spanDays > 366) return { error: "A custom range can be at most 1 year." };
    return { from, to };
  }
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString().slice(0, 10);
  const months = preset === "last-month" ? 1 : preset === "last-3-months" ? 3 : preset === "last-6-months" ? 6 : 12;
  return { from: shiftMonths(now, months), to };
};
