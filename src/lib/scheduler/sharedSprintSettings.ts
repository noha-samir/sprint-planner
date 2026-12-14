import type { Config, ReleaseStrategy } from "./types";

/** Sprint settings every squad shares. A super admin edits them; each squad's sprint keeps a copy. */
export type SharedSprintSettings = {
  /** Working hours per person per day, breaks and meetings included. */
  hoursPerDay: number;
  /** Development (story) hours inside each working day; the rest is preparations. */
  devHoursPerDay: number;
  /** First working hour of the day (local, 0–23). */
  workdayStartHour: number;
  /** Working days in a normal sprint. */
  sprintWorkingDays: number;
  /** Release ordering a new squad starts with; each squad's EM may choose another. */
  defaultReleaseStrategy: ReleaseStrategy;
  /** Public holidays (yyyy-MM-dd), sorted. A sprint only counts the ones in its window. */
  holidays: string[];
  /** Weekend days (0 = Sunday … 6 = Saturday). The release warning is the day before, planning the day after. */
  weekendDays: number[];
  /** Hour after which a production release moves to the next working day. */
  releaseCutoffHour: number;
  /** Hour of a production release that moved past the cutoff. */
  nextDayReleaseHour: number;
};

/** How a super admin's change reaches the squads. */
export type SprintSettingsApplyMode = "now" | "next_sprint";

/** 8 hours a day (6 development + 2 breaks, meetings and stand-ups), 10:00–18:00, 10-day sprint, Friday–Saturday weekend, 16:00 cutoff, 10:00 next-day release. */
export const SPRINT_SETTINGS_DEFAULTS: SharedSprintSettings = {
  hoursPerDay: 8,
  devHoursPerDay: 6,
  workdayStartHour: 10,
  sprintWorkingDays: 10,
  defaultReleaseStrategy: "earliestStoriesFirst",
  holidays: [],
  weekendDays: [5, 6],
  releaseCutoffHour: 16,
  nextDayReleaseHour: 10,
};

/** Sorted, de-duplicated weekday numbers (0–6). */
export const normalizeWeekendDays = (days: readonly number[]): number[] =>
  [...new Set(days.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort((a, b) => a - b);

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** Sorted, de-duplicated valid yyyy-MM-dd dates. */
export const normalizeHolidayDates = (dates: readonly string[]): string[] =>
  [...new Set(dates.map((date) => date.trim()).filter((date) => DATE_KEY.test(date)))].sort();

/** Problems with settings a super admin submitted; empty when they can be saved. */
export const sharedSprintSettingsErrors = (settings: SharedSprintSettings): string[] => {
  const errors: string[] = [];
  if (!Number.isInteger(settings.hoursPerDay) || settings.hoursPerDay < 1 || settings.hoursPerDay > 24) {
    errors.push("Hours per day must be a whole number from 1 to 24.");
  }
  if (
    !Number.isInteger(settings.devHoursPerDay) ||
    settings.devHoursPerDay < 1 ||
    settings.devHoursPerDay > settings.hoursPerDay
  ) {
    errors.push("Development hours per day must be a whole number from 1 to the hours per day.");
  }
  if (!Number.isInteger(settings.workdayStartHour) || settings.workdayStartHour < 0 || settings.workdayStartHour > 23) {
    errors.push("Workday start must be an hour from 0 to 23.");
  }
  if (!Number.isInteger(settings.sprintWorkingDays) || settings.sprintWorkingDays < 1 || settings.sprintWorkingDays > 60) {
    errors.push("Sprint length must be from 1 to 60 working days.");
  }
  if (settings.defaultReleaseStrategy !== "earliestStoriesFirst" && settings.defaultReleaseStrategy !== "latestReleaseOnly") {
    errors.push("Unknown release ordering.");
  }
  if (settings.holidays.some((date) => !DATE_KEY.test(date))) {
    errors.push("Holidays must be dates (yyyy-MM-dd).");
  }
  const weekend = normalizeWeekendDays(settings.weekendDays);
  if (weekend.length !== settings.weekendDays.length || weekend.length < 1 || weekend.length > 5) {
    errors.push("Pick from 1 to 5 different weekend days.");
  }
  if (!Number.isInteger(settings.releaseCutoffHour) || settings.releaseCutoffHour < 0 || settings.releaseCutoffHour > 23) {
    errors.push("Release cutoff must be an hour from 0 to 23.");
  }
  if (!Number.isInteger(settings.nextDayReleaseHour) || settings.nextDayReleaseHour < 0 || settings.nextDayReleaseHour > 23) {
    errors.push("Next-day release time must be an hour from 0 to 23.");
  }
  return errors;
};

/**
 * A squad's sprint config with the shared hours, workday start and holidays applied.
 * The normal sprint length applies only when the sprint has no custom end date.
 * Sprint dates and the squad's own release ordering are left as they are.
 */
export const withSharedSprintSettings = (config: Config, shared: SharedSprintSettings): Config => ({
  ...config,
  hoursPerDay: shared.hoursPerDay,
  workdayStartHour: shared.workdayStartHour,
  sprintWorkingDays: config.sprintEndDate ? config.sprintWorkingDays : shared.sprintWorkingDays,
  extraHolidays: [...shared.holidays],
  weekendDays: [...shared.weekendDays],
  releaseCutoffHour: shared.releaseCutoffHour,
  nextDayReleaseHour: shared.nextDayReleaseHour,
});
