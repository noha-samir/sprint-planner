/** Small per-story helpers for the scheduling engine: hour splits, assignee fallbacks, block bounds and the buffer and release-day rules. */
import { advanceByWorkingHours, getScheduleEpoch, nextWorkingStart, parseCalendarDate } from "../calendar";
import { effectiveIosHours } from "../mobilePlatform";
import type { Config, ScheduledBlock, Task, ThursdayReleaseScope } from "../types";

/** Says which of the UAT and production release dates fall on a Thursday. */
export const resolveThursdayReleaseScope = (
  uatReleaseDate: Date | null,
  productionReleaseDate: Date | null,
): ThursdayReleaseScope => {
  const uatThu = uatReleaseDate != null && uatReleaseDate.getDay() === 4;
  const prodThu = productionReleaseDate != null && productionReleaseDate.getDay() === 4;
  if (uatThu && prodThu) return "both";
  if (uatThu) return "uat";
  if (prodThu) return "production";
  return "none";
};

const bufferHours = (task: Task) => task.bufferHours ?? 0;

/** A story's schedule weight: its longest dev discipline plus integration, QC and buffer hours. */
export const weightTask = (task: Task) =>
  Math.max(task.feHours, task.beHours, task.androidHours ?? 0, effectiveIosHours(task)) +
  task.integrationHours +
  task.qcHours +
  bufferHours(task);

/** The latest of the given end dates, or the epoch when none is set. */
export const maxOfEnds = (epoch: Date, ...ends: Array<Date | null>): Date => {
  const valid = ends.filter((value): value is Date => value != null);
  if (valid.length === 0) return new Date(epoch);
  return valid.reduce((latest, current) => (current > latest ? current : latest));
};

/** When mobile work may start: the story's mobile start date if set, else the epoch. */
export const resolveMobileReadyAt = (task: Task, epoch: Date, config: Config): Date => {
  const raw = typeof task.moStartDate === "string" ? task.moStartDate.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(epoch);
  }
  return nextWorkingStart(parseCalendarDate(raw), config);
};
/** True when the story has a PO priority (Order number). */
export const hasPoPriority = (task: Task) => task.poPriority !== null;

/** Splits hours evenly across assignees, rounding to 2 decimals with the remainder on the last one. */
export const splitHours = (hours: number, assigneesCount: number): number[] => {
  if (assigneesCount <= 0) {
    return [];
  }
  const base = Math.floor((hours / assigneesCount) * 100) / 100;
  const chunks = Array(assigneesCount).fill(base);
  const total = chunks.reduce((sum, chunk) => sum + chunk, 0);
  chunks[chunks.length - 1] += Math.round((hours - total) * 100) / 100;
  return chunks;
};

/** The assignee list, or a single placeholder name when it is empty. */
export const resolveAssignees = (assignees: string[] | undefined, fallback: string): string[] =>
  assignees && assignees.length > 0 ? assignees : [fallback];

/** The latest end among the blocks, or null when there are none. */
export const maxEnd = (blocks: ScheduledBlock[]): Date | null => {
  if (!blocks.length) {
    return null;
  }
  return blocks.reduce((max, item) => (item.end > max ? item.end : max), blocks[0].end);
};

/** The earliest start among the blocks, or null when there are none. */
export const minStart = (blocks: ScheduledBlock[]): Date | null => {
  if (!blocks.length) {
    return null;
  }
  return blocks.reduce((min, item) => (item.start < min ? item.start : min), blocks[0].start);
};

/** Buffer runs after QC when present; otherwise from replan epoch (e.g. Mark Progress from Buffer step). */
export const resolveBufferWindow = (
  qcEnd: Date | null,
  bufferHoursRemaining: number,
  config: Config,
): { bufferStart: Date | null; bufferEnd: Date | null } => {
  if (bufferHoursRemaining <= 0) {
    return { bufferStart: qcEnd, bufferEnd: qcEnd };
  }
  const bufferStart = qcEnd ?? nextWorkingStart(getScheduleEpoch(config), config);
  return {
    bufferStart,
    bufferEnd: advanceByWorkingHours(bufferStart, bufferHoursRemaining, config),
  };
};
