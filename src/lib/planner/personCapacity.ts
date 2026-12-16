import { addDays, format, parseISO } from "date-fns";
import { dateKey, effectiveHoursPerDay, getSprintSlotCalendarDays, isSprintCalendarSlotDay } from "@/lib/scheduler/calendar";
import { hoursForResourceOnTask } from "@/lib/planner/resourceInsightTasks";
import type { Config, Resource, Task } from "@/lib/scheduler/types";

export type AccountSquadRow = {
  accountId: string;
  squadId: string;
  squadName: string;
  resourceName: string;
};

/**
 * Accounts that appear on more than one squad and do not have a home yet.
 * @param rows - Assignee map rows with a squad name.
 * @param homeAccountIds - Accounts that already have a home squad.
 */
export const duplicateHomeAccounts = (
  rows: AccountSquadRow[],
  homeAccountIds: ReadonlySet<string>,
): AccountSquadRow[][] => {
  const byAccount = new Map<string, AccountSquadRow[]>();
  for (const row of rows) {
    const accountId = row.accountId.trim();
    if (!accountId || homeAccountIds.has(accountId)) continue;
    const list = byAccount.get(accountId) ?? [];
    if (!list.some((item) => item.squadId === row.squadId)) list.push(row);
    byAccount.set(accountId, list);
  }
  return [...byAccount.values()].filter((list) => list.length > 1);
};

/**
 * Inclusive calendar dates from start through end (yyyy-MM-dd). Empty when the range is invalid.
 * @param startDate - First day off.
 * @param endDate - Last day off.
 */
export const expandDateRange = (startDate: string, endDate: string): string[] => {
  const start = parseISO(startDate);
  const end = parseISO(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return [];
  const dates: string[] = [];
  let cursor = start;
  let guard = 0;
  while (cursor <= end && guard < 400) {
    dates.push(format(cursor, "yyyy-MM-dd"));
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return dates;
};

/**
 * True when a day off costs working time: not a weekend day and not a public holiday. The planning day counts, as on
 * the Capacity page (a day off there also drops that day's meetings).
 * @param config - Squad calendar (weekend and holidays).
 * @param day - yyyy-MM-dd.
 */
export const isVacationWorkingDay = (config: Config, day: string): boolean => {
  const parsed = parseISO(day);
  if (Number.isNaN(parsed.getTime())) return false;
  return isSprintCalendarSlotDay(parsed, config) && !config.extraHolidays.includes(day);
};

/**
 * Vacation dates that fall on a working day inside this squad's sprint window.
 * Public holidays and weekends are already non-working, so they are not counted twice.
 * @param config - Open squad calendar.
 * @param vacationDates - yyyy-MM-dd days off.
 */
export const vacationWorkingDayKeys = (config: Config, vacationDates: string[]): string[] => {
  const window = new Set(getSprintSlotCalendarDays(config).map((day) => dateKey(day)));
  return vacationDates.filter((day) => window.has(day) && isVacationWorkingDay(config, day));
};

export type VacationSpan = { id: string; startDate: string; endDate: string };

export type VacationSummary = {
  workingDayKeys: string[];
  hoursOff: number;
};

/**
 * Working days and hours this person loses inside the sprint, counting each day once.
 * @param config - Open squad calendar.
 * @param ranges - Full-day vacation ranges.
 */
export const summarizeVacationRanges = (config: Config, ranges: VacationSpan[]): VacationSummary => {
  const dates = [...new Set(ranges.flatMap((range) => expandDateRange(range.startDate, range.endDate)))];
  const workingDayKeys = vacationWorkingDayKeys(config, dates);
  return {
    workingDayKeys,
    hoursOff: workingDayKeys.length * effectiveHoursPerDay(config),
  };
};

/**
 * Working days and hours off between two dates, including days outside the sprint.
 * Each calendar day is counted once. Weekend days and public holidays are skipped.
 * @param config - Squad calendar (hours per day, holidays, weekend, planning day).
 * @param ranges - Full-day vacation ranges.
 * @param start - First day to include.
 * @param end - Last day to include.
 */
export const summarizeVacationRangesBetween = (
  config: Config,
  ranges: VacationSpan[],
  start: Date,
  end: Date,
): VacationSummary => {
  const dates = [...new Set(ranges.flatMap((range) => expandDateRange(range.startDate, range.endDate)))];
  const workingDayKeys = dates.filter((day) => {
    const parsed = parseISO(day);
    if (Number.isNaN(parsed.getTime()) || parsed < start || parsed > end) return false;
    return isVacationWorkingDay(config, day);
  });
  return {
    workingDayKeys,
    hoursOff: workingDayKeys.length * effectiveHoursPerDay(config),
  };
};

/**
 * Working days and hours of the whole vacation, inside and outside the sprint (weekends and holidays skipped).
 * @param config - Squad calendar.
 * @param ranges - Full-day vacation ranges.
 */
export const summarizeVacationTotal = (config: Config, ranges: VacationSpan[]): VacationSummary => {
  const dates = [...new Set(ranges.flatMap((range) => expandDateRange(range.startDate, range.endDate)))].sort();
  const workingDayKeys = dates.filter((day) => isVacationWorkingDay(config, day));
  return { workingDayKeys, hoursOff: workingDayKeys.length * effectiveHoursPerDay(config) };
};

/**
 * Hours of this person on the supplied stories only. Pass one squad's stories to ignore the other squad.
 * @param resource - Person on that squad.
 * @param tasks - Stories on that squad.
 * @param resources - Roster used to split a shared story.
 */
export const hoursOnSquadStories = (resource: Resource, tasks: Task[], resources: Resource[]): number =>
  tasks.reduce((sum, task) => sum + hoursForResourceOnTask(task, resource, resources), 0);

const bumpHours = (value: number, delta: number): number =>
  Math.max(0, Math.round((value + delta) * 100) / 100);

/**
 * Change a carried story's remaining hours by the difference this person entered.
 * Shared stories move the role total by that difference, so the other role's hours stay as they are.
 * @param task - Story on the board.
 * @param resource - Person whose carried hours are being edited.
 * @param resources - Roster used to know this person's current share.
 * @param nextHours - Carried hours still left for this person.
 */
export const carriedHoursPatch = (
  task: Task,
  resource: Resource,
  resources: Resource[],
  nextHours: number,
): Partial<Task> | null => {
  if (!Number.isFinite(nextHours) || nextHours < 0) return null;
  const current = hoursForResourceOnTask(task, resource, resources);
  const delta = Math.round((nextHours - current) * 100) / 100;
  if (Math.abs(delta) < 0.001) return null;

  if (resource.type === "FE") {
    return {
      feHours: bumpHours(task.feHours, delta),
      ...(task.remainingFeHours != null ? { remainingFeHours: bumpHours(task.remainingFeHours, delta) } : {}),
    };
  }
  if (resource.type === "BE") {
    return {
      beHours: bumpHours(task.beHours, delta),
      ...(task.remainingBeHours != null ? { remainingBeHours: bumpHours(task.remainingBeHours, delta) } : {}),
    };
  }
  if (resource.type === "QC") {
    return {
      qcHours: bumpHours(task.qcHours, delta),
      ...(task.remainingQcHours != null ? { remainingQcHours: bumpHours(task.remainingQcHours, delta) } : {}),
    };
  }
  if (resource.type === "MO") {
    const onAndroid = (task.androidDevs ?? []).some(
      (label) => label.trim().toLowerCase() === resource.name.trim().toLowerCase(),
    );
    if (onAndroid || !(task.needsIos && (task.iosDevs ?? []).length)) {
      return {
        androidHours: bumpHours(task.androidHours, delta),
        ...(task.remainingAndroidHours != null
          ? { remainingAndroidHours: bumpHours(task.remainingAndroidHours, delta) }
          : {}),
      };
    }
    return {
      iosHours: bumpHours(task.iosHours, delta),
      ...(task.remainingIosHours != null ? { remainingIosHours: bumpHours(task.remainingIosHours, delta) } : {}),
    };
  }
  return null;
};

/**
 * Calendar for one person: their vacation as extra non-working days, and each day shortened by their reserved
 * activities (story hours left that day). Borrowed people's days off are omitted so they do not move the other
 * squad's plan.
 * @param config - Squad calendar, including personOffDays for home people and personStoryHours.
 * @param personName - Assignee being scheduled.
 */
export const configForPerson = (config: Config, personName: string): Config => {
  const extra = config.personOffDays?.[personName];
  const storyHours = config.personStoryHours?.[personName];
  if (!extra?.length && !storyHours) return config;
  return {
    ...config,
    ...(extra?.length ? { extraHolidays: [...new Set([...config.extraHolidays, ...extra])] } : {}),
    ...(storyHours ? { storyHoursByDay: storyHours } : {}),
  };
};
