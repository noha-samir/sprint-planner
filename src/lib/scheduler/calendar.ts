import { addDays, differenceInCalendarDays, format, parseISO, setHours, setMinutes } from "date-fns";
import type { Config, ThursdayReleaseScope } from "./types";
import { SPRINT_SETTINGS_DEFAULTS } from "./sharedSprintSettings";

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Weekend days of the config (0 = Sunday … 6 = Saturday); the shared default when unset or empty. */
export const weekendDaysOf = (config: Pick<Config, "weekendDays">): number[] => {
  const days = (config.weekendDays ?? []).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
  return days.length > 0 && days.length < 7 ? days : SPRINT_SETTINGS_DEFAULTS.weekendDays;
};

const isWeekendDay = (date: Date, config: Pick<Config, "weekendDays">) => weekendDaysOf(config).includes(date.getDay());

/**
 * Weekday of the release warning: the last working day before the weekend (Thursday for a Friday–Saturday weekend).
 * @returns 0 = Sunday … 6 = Saturday.
 */
export const lastWorkingWeekday = (config: Pick<Config, "weekendDays">): number => {
  const weekend = weekendDaysOf(config);
  for (let day = 0; day < 7; day += 1) {
    if (!weekend.includes(day) && weekend.includes((day + 1) % 7)) return day;
  }
  return 4;
};

/**
 * Weekday of the planning day: the first working day after the weekend (Sunday for a Friday–Saturday weekend).
 * @returns 0 = Sunday … 6 = Saturday.
 */
export const firstWorkingWeekday = (config: Pick<Config, "weekendDays">): number => {
  const weekend = weekendDaysOf(config);
  for (let day = 0; day < 7; day += 1) {
    if (!weekend.includes(day) && weekend.includes((day + 6) % 7)) return day;
  }
  return 0;
};

/** English name of a weekday (0 = Sunday). */
export const weekdayName = (day: number): string => WEEKDAY_NAMES[((day % 7) + 7) % 7];

/**
 * The first planning day on or after `from`: the next first working day after the weekend.
 * @returns yyyy-MM-dd.
 */
export const nextPlanningDayKey = (from: Date, config: Pick<Config, "weekendDays">): string => {
  const target = firstWorkingWeekday(config);
  return dateKey(addDays(from, (target - from.getDay() + 7) % 7));
};

/** Says which of the UAT and production release dates fall on the last working day before the weekend. */
export const resolveThursdayReleaseScope = (
  uatReleaseDate: Date | null,
  productionReleaseDate: Date | null,
  config: Pick<Config, "weekendDays">,
): ThursdayReleaseScope => {
  const warningDay = lastWorkingWeekday(config);
  const uatThu = uatReleaseDate != null && uatReleaseDate.getDay() === warningDay;
  const prodThu = productionReleaseDate != null && productionReleaseDate.getDay() === warningDay;
  if (uatThu && prodThu) return "both";
  if (uatThu) return "uat";
  if (prodThu) return "production";
  return "none";
};

/** Local calendar day key (yyyy-MM-dd). Prefer this over `toISOString().slice(0, 10)` (UTC). */
export const dateKey = (date: Date) => format(date, "yyyy-MM-dd");

/** Parse a yyyy-MM-dd config value as local midnight (not UTC). */
export const parseCalendarDate = (value: string) => parseISO(value);

/** Today's local date key (yyyy-MM-dd). */
export const todayDateKey = () => dateKey(new Date());

/** Working hours per day from config, falling back to the default and never below 1. */
export const effectiveHoursPerDay = (config: Config) => Math.max(1, config.hoursPerDay || SPRINT_SETTINGS_DEFAULTS.hoursPerDay);

const MS_IN_DAY = 24 * 60 * 60 * 1000;

const workdayStartHour = (config: Config) =>
  Math.max(0, Math.min(23, config.workdayStartHour ?? SPRINT_SETTINGS_DEFAULTS.workdayStartHour));

/** Same day as `date`, set to the configured workday start hour. */
export const toWorkdayStart = (date: Date, config: Config) =>
  setMinutes(setHours(date, workdayStartHour(config)), 0);

/**
 * Hours of work on that day: a person's story hours when their calendar lists the day (the day's hours minus
 * reserved activities), else the hours per day.
 */
export const workHoursOnDay = (date: Date, config: Config): number => {
  const full = effectiveHoursPerDay(config);
  const own = config.storyHoursByDay?.[dateKey(date)];
  return typeof own === "number" && Number.isFinite(own) ? Math.max(0, Math.min(full, own)) : full;
};

/** Same day as `date`, set to workday start plus that day's work hours (minutes kept for part hours). */
export const toWorkdayEnd = (date: Date, config: Config) => {
  const minutes = Math.round(workHoursOnDay(date, config) * 60);
  return setMinutes(setHours(date, workdayStartHour(config)), minutes);
};

/** Time the schedule starts from: `replanAsOf` if valid, else the sprint start, moved to the next working time. */
export const getScheduleEpoch = (config: Config): Date => {
  const raw = config.replanAsOf?.trim();
  if (raw) {
    const parsed = parseISO(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return nextWorkingStart(parsed, config);
    }
  }
  return nextWorkingStart(parseISO(config.sprintStartDate), config);
};

/**
 * Planning days follow a 14-day cycle from `planningSunday` (anchor date: the sprint start, normally the first working
 * day after the weekend), but a sprint has one planning day only: inside the sprint window just the first cycle day
 * counts, and later cycle days in a sprint longer than two weeks are normal working days. Outside the window (work
 * that runs past the sprint end) the cycle applies as before.
 */
const isPlanningCycleSunday = (date: Date, config: Config): boolean => {
  const anchor = parseISO(config.planningSunday);
  if (Number.isNaN(anchor.getTime())) return false;
  const anchorStart = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  const dateStart = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayDiff = Math.round((dateStart.getTime() - anchorStart.getTime()) / MS_IN_DAY);
  if (dayDiff < 0 || dayDiff % 14 !== 0) return false;
  const sprintStart = parseISO(config.sprintStartDate);
  if (Number.isNaN(sprintStart.getTime())) return true;
  const key = dateKey(dateStart);
  const slots = getSprintSlotCalendarDays(config);
  const lastKey = dateKey(slots[slots.length - 1] ?? sprintStart);
  if (key < dateKey(sprintStart) || key > lastKey) return true;
  // Inside the sprint window: only the first cycle day on or after the sprint start.
  const from = sprintStart.getTime() > anchorStart.getTime() ? sprintStart : anchorStart;
  const sinceAnchor = Math.round((from.getTime() - anchorStart.getTime()) / MS_IN_DAY);
  return key === dateKey(addDays(from, (14 - (sinceAnchor % 14)) % 14));
};

/** True on the sprint's planning day (one per sprint; see `isPlanningCycleSunday`). */
export const isPlanningDay = (date: Date, config: Config): boolean => isPlanningCycleSunday(date, config);

/** True for weekend days, the sprint's planning day and configured extra holidays. */
export const isNonWorkingDay = (date: Date, config: Config): boolean => {
  if (isWeekendDay(date, config)) {
    return true;
  }
  if (isPlanningCycleSunday(date, config)) {
    return true;
  }

  return config.extraHolidays.includes(dateKey(date));
};

/** True when the day gets a column in the sprint calendar (every day except the weekend). */
export const isSprintCalendarSlotDay = (date: Date, config: Config): boolean => !isWeekendDay(date, config);

/** `date` itself if it is inside working hours, else the start of the next work window. */
export const nextWorkingStart = (date: Date, config: Config): Date => {
  let current = new Date(date);
  while (isNonWorkingDay(current, config)) {
    current = toWorkdayStart(addDays(current, 1), config);
  }

  const dayStart = toWorkdayStart(current, config);
  const dayEnd = toWorkdayEnd(current, config);
  // A day with no work hours left (reserved activities fill it) is skipped like the end of a day.
  if (current >= dayEnd || dayEnd.getTime() <= dayStart.getTime()) {
    return nextWorkingStart(toWorkdayStart(addDays(current, 1), config), config);
  }
  if (current < dayStart) {
    return dayStart;
  }
  return current;
};

/** Start of the next calendar day's work window (skips non-working days). */
const nextDayWorkingStart = (date: Date, config: Config): Date =>
  nextWorkingStart(toWorkdayStart(addDays(toWorkdayStart(date, config), 1), config), config);

/** Time reached after spending `hours` of working time from `start`, skipping non-working time. */
export const advanceByWorkingHours = (start: Date, hours: number, config: Config): Date => {
  if (hours <= 0) {
    return start;
  }

  let remaining = hours;
  let cursor = nextWorkingStart(start, config);

  while (remaining > 0) {
    if (isNonWorkingDay(cursor, config)) {
      cursor = nextDayWorkingStart(cursor, config);
      continue;
    }

    const dayStart = toWorkdayStart(cursor, config);
    const dayEnd = toWorkdayEnd(cursor, config);
    if (cursor < dayStart) {
      cursor = dayStart;
    }

    const hoursLeftToday = Math.max(0, (dayEnd.getTime() - cursor.getTime()) / (1000 * 60 * 60));
    if (hoursLeftToday <= 0) {
      cursor = nextDayWorkingStart(cursor, config);
      continue;
    }

    const spend = Math.min(hoursLeftToday, remaining);
    cursor = new Date(cursor.getTime() + spend * 60 * 60 * 1000);
    remaining -= spend;

    if (remaining > 0) {
      // Move to the next day's workday start — not addDays(endOfDay), which skips a day.
      cursor = nextDayWorkingStart(cursor, config);
    }
  }

  return cursor;
};

/** Workday end of the `days`-th working day, counting the first working day from `start` as day 1. */
export const addWorkingDays = (start: Date, days: number, config: Config): Date => {
  if (days <= 0) {
    return toWorkdayEnd(nextWorkingStart(start, config), config);
  }
  let cursor = nextWorkingStart(start, config);
  let left = days - 1;
  while (left > 0) {
    cursor = addDays(cursor, 1);
    if (!isNonWorkingDay(cursor, config)) {
      left -= 1;
    }
  }
  return toWorkdayEnd(cursor, config);
};

/**
 * Calendar slot days of the sprint, from start to `sprintEndDate` when set,
 * otherwise `sprintWorkingDays` slots (default 10).
 */
export const getSprintSlotCalendarDays = (config: Config): Date[] => {
  const slots: Date[] = [];
  let cursor = parseISO(config.sprintStartDate);
  let guard = 0;
  const endKey = typeof config.sprintEndDate === "string" ? config.sprintEndDate.trim() : "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(endKey)) {
    const end = parseISO(endKey);
    while (cursor.getTime() <= end.getTime() && guard < 400) {
      if (isSprintCalendarSlotDay(cursor, config)) {
        slots.push(new Date(cursor));
      }
      cursor = addDays(cursor, 1);
      guard += 1;
    }
    return slots.length > 0 ? slots : [parseISO(config.sprintStartDate)];
  }
  const targetSlots = Math.max(1, config.sprintWorkingDays || 10);
  while (slots.length < targetSlots && guard < 400) {
    if (isSprintCalendarSlotDay(cursor, config)) {
      slots.push(new Date(cursor));
    }
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return slots;
};

/** Number of working days among the sprint slot days (at least 1). */
export const getSprintWorkingDayCountInWindow = (config: Config): number =>
  Math.max(1, getSprintSlotCalendarDays(config).filter((d) => !isNonWorkingDay(d, config)).length);

/** Working hours per day times working days in the sprint (at least 1). */
export const totalWorkingHoursForSprint = (config: Config): number =>
  Math.max(1, effectiveHoursPerDay(config) * getSprintWorkingDayCountInWindow(config));

/** Workday end of the sprint's last working slot day. */
export const getSprintWindowEnd = (config: Config): Date => {
  const slots = getSprintSlotCalendarDays(config);
  for (let i = slots.length - 1; i >= 0; i -= 1) {
    if (!isNonWorkingDay(slots[i], config)) {
      return toWorkdayEnd(slots[i], config);
    }
  }
  return toWorkdayEnd(nextWorkingStart(parseISO(config.sprintStartDate), config), config);
};

/**
 * Calendar days since the sprint window's last working day.
 * @param config Sprint config (start date, working days, holidays).
 * @param now Reference time (defaults to the current time).
 * @returns 0 while the sprint is still running (including its last day), otherwise 1, 2, ….
 */
export const daysPastSprintWindowEnd = (config: Config, now: Date = new Date()): number =>
  Math.max(0, differenceInCalendarDays(now, getSprintWindowEnd(config)));

/** Moves a planning-cycle Sunday to the next working start; other dates are returned as is. */
export const shiftIfPlanningSunday = (date: Date, config: Config): Date => {
  if (!isPlanningCycleSunday(date, config)) {
    return date;
  }
  return nextWorkingStart(addDays(date, 1), config);
};

/** True when `date` falls in the final hour of that day's work window (or at day end). */
export const isInLastWorkdayHour = (date: Date, config: Config): boolean => {
  const dayEnd = toWorkdayEnd(date, config);
  const lastHourStart = new Date(dayEnd.getTime() - 60 * 60 * 1000);
  return date.getTime() >= lastHourStart.getTime();
};

/**
 * UAT ready time after QC (+ buffer). If that lands in the last workday hour,
 * UAT opens at the first hour of the next working day.
 */
export const resolveUatReleaseDate = (readyAt: Date, config: Config): Date => {
  let uat = shiftIfPlanningSunday(readyAt, config);
  if (isInLastWorkdayHour(uat, config)) {
    uat = nextDayWorkingStart(uat, config);
    uat = shiftIfPlanningSunday(uat, config);
  }
  return uat;
};

/** Next working day after `date`, at the same time of day. */
export const getNextBusinessDayFrom = (date: Date, config: Config): Date => {
  const candidate = addDays(date, 1);
  const atSameTime = new Date(candidate);
  while (isNonWorkingDay(atSameTime, config)) {
    atSameTime.setDate(atSameTime.getDate() + 1);
  }
  return shiftIfPlanningSunday(atSameTime, config);
};

/** Hour after which a production release moves to the next working day (16 by default). */
export const releaseCutoffHourOf = (config: Pick<Config, "releaseCutoffHour">): number =>
  validHour(config.releaseCutoffHour) ?? SPRINT_SETTINGS_DEFAULTS.releaseCutoffHour;

/** Hour a production release moved past the cutoff happens at on the next working day (10 by default). */
export const nextDayReleaseHourOf = (config: Pick<Config, "nextDayReleaseHour">): number =>
  validHour(config.nextDayReleaseHour) ?? SPRINT_SETTINGS_DEFAULTS.nextDayReleaseHour;

const validHour = (value: number | null | undefined): number | null =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 23 ? (value as number) : null;

/**
 * Production release: next working day at the UAT time. If that is after the cutoff hour
 * (16:00 by default), it moves to the next-day release hour (10:00 by default) on the following working day.
 */
export const getProductionReleaseDateFrom = (uatReleaseDate: Date, config: Config): Date => {
  const cutoffHour = releaseCutoffHourOf(config);
  const nextDayReleaseHour = nextDayReleaseHourOf(config);
  const nextBusinessDay = getNextBusinessDayFrom(uatReleaseDate, config);
  let productionRelease = setMinutes(
    setHours(nextBusinessDay, uatReleaseDate.getHours()),
    uatReleaseDate.getMinutes(),
  );

  const isAfterCutoff =
    productionRelease.getHours() > cutoffHour ||
    (productionRelease.getHours() === cutoffHour &&
      (productionRelease.getMinutes() > 0 ||
        productionRelease.getSeconds() > 0 ||
        productionRelease.getMilliseconds() > 0));

  if (isAfterCutoff) {
    const dayAfterProduction = getNextBusinessDayFrom(productionRelease, config);
    productionRelease = setMinutes(setHours(dayAfterProduction, nextDayReleaseHour), 0);
  }

  return productionRelease;
};
