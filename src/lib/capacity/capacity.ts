/**
 * Capacity numbers per person and sprint: reserved hours from the shared activity list, how they fall on each
 * working day, and what is left for story work after vacation and Jira sub-task hours.
 */
import type { PersonTitle } from "@/lib/access/personTitle";
import {
  CAPACITY_LEVELS,
  sortActivitiesByWhen,
  type ActivityTrack,
  type ActivityWhen,
  type CapacityLevel,
  type LevelHours,
  type ReservedActivity,
} from "./activities";

/** A person's track from their title; null for titles that only take "All" activities (managers). */
export const trackFromTitle = (title: PersonTitle | null | undefined): Exclude<ActivityTrack, "all"> | null => {
  switch (title) {
    case "Backend":
      return "be";
    case "Frontend":
      return "fe";
    case "Mobile":
      return "mobile";
    case "Quality Control":
      return "qa";
    default:
      return null;
  }
};

/** Titles the Capacity page leaves out (not planned by squad capacity). */
export const titleLeftOutOfCapacity = (title: PersonTitle | null | undefined): boolean => title === "Product Manager";

/** The sprint a calculation runs on. */
export type CapacitySprint = {
  /** Working days of the sprint in order (yyyy-MM-dd); holidays and weekends already removed. */
  workingDays: readonly string[];
  /** The planning day (normally the first working day). A day outside `workingDays` means none. */
  planningDay: string;
  /** Working hours per person per day (shared sprint rule). */
  hoursPerDay: number;
  /**
   * Working days with no story work: every planning day of the sprint (a sprint longer than two weeks has more
   * than one). The board books no tasks on them, so their hours not taken by meetings are not free for tasks.
   * Left out: just the planning day.
   */
  noTaskDays?: readonly string[];
  /** Weekend weekdays (0 = Sunday … 6 = Saturday); the first week of the sprint ends before the first of them. */
  weekendDays?: readonly number[];
};

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** The sprint's working days with no story work (the planning days). */
export const noTaskDaysOf = (sprint: CapacitySprint): readonly string[] =>
  sprint.noTaskDays ?? (sprint.workingDays.includes(sprint.planningDay) ? [sprint.planningDay] : []);

/** Working days other than the planning day. */
const daysExceptPlanning = (sprint: CapacitySprint): string[] =>
  sprint.workingDays.filter((day) => day !== sprint.planningDay);

/** Hours of one level-cell for this sprint. */
const cellHours = (cell: LevelHours, sprint: CapacitySprint, teamMembers: number): number => {
  switch (cell.per) {
    case "workingDay":
      return cell.hours * daysExceptPlanning(sprint).length;
    case "teamMember":
      return cell.hours * teamMembers;
    default:
      return cell.hours;
  }
};

/** Whether an activity counts for a person on this track. */
const appliesToTrack = (activity: ReservedActivity, track: ActivityTrack | null): boolean =>
  activity.tracks.length === 0 || (track !== null && track !== "all" && activity.tracks.includes(track));

/** The person a calculation is for. */
export type CapacityPerson = {
  level: CapacityLevel;
  track: Exclude<ActivityTrack, "all"> | null;
  /** Their 1-1 day: a working day number of the sprint (1 = first). Null or left out = the default day. */
  oneToOneDay?: number | null;
  /**
   * The team members' 1-1 days (one entry per member, null = default): per-team-member hours of a 1-1-day activity
   * fall on these days. Left out: every member on the default day.
   */
  teamOneToOneDays?: readonly (number | null)[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

const dayTime = (day: string): number => Date.parse(`${day}T00:00:00Z`);

/** Whether a weekend day lies between two working days (both left out). */
const weekendBetween = (from: string, to: string, weekend: ReadonlySet<number>): boolean => {
  for (let time = dayTime(from) + DAY_MS; time < dayTime(to); time += DAY_MS) {
    if (weekend.has(new Date(time).getUTCDay())) return true;
  }
  return false;
};

/** Index of the last working day of the week that starts at `startIndex`: before the next weekend, within 7 days. */
const weekEndIndex = (sprint: CapacitySprint, startIndex: number, weekend: ReadonlySet<number>): number => {
  const days = sprint.workingDays;
  let pick = startIndex;
  for (let index = startIndex + 1; index < days.length; index += 1) {
    if (dayTime(days[index]) - dayTime(days[startIndex]) > 6 * DAY_MS) break;
    if (weekendBetween(days[pick], days[index], weekend)) break;
    pick = index;
  }
  return pick;
};

/**
 * The default 1-1 day: the last working day of the sprint's first week (before its first weekend, within 7 days of
 * its first working day). A sprint that starts on the last working day of a week takes the end of the next week.
 * Day keys that are not dates fall back to the 5th working day (or the last, in a shorter sprint).
 * @returns The day key, or null for a sprint with no working days.
 */
export const defaultOneToOneDay = (sprint: CapacitySprint): string | null => {
  const days = sprint.workingDays;
  if (days.length === 0) return null;
  if (days.some((day) => Number.isNaN(dayTime(day)))) return days[Math.min(5, days.length) - 1];
  const weekend = new Set(sprint.weekendDays ?? []);
  const firstWeekEnd = weekEndIndex(sprint, 0, weekend);
  return days[firstWeekEnd === 0 && days.length > 1 ? weekEndIndex(sprint, 1, weekend) : firstWeekEnd];
};

/**
 * The working day a 1-1 falls on: the chosen day number (a day past the sprint end becomes the last day), or the
 * default day when none is chosen.
 * @param dayNumber - The person's 1-1 day (1 = first working day); null or left out = default.
 */
export const oneToOneDayOf = (sprint: CapacitySprint, dayNumber?: number | null): string | null => {
  if (sprint.workingDays.length === 0) return null;
  if (!dayNumber || !Number.isFinite(dayNumber)) return defaultOneToOneDay(sprint);
  return sprint.workingDays[Math.min(Math.max(1, Math.round(dayNumber)), sprint.workingDays.length) - 1];
};

/** Each activity that applies to the person, with the level cell used and its hours this sprint. */
const reservedCells = (
  person: CapacityPerson,
  activities: readonly ReservedActivity[],
  sprint: CapacitySprint,
  teamMembers: number,
): { activity: ReservedActivity; cell: LevelHours; hours: number }[] => {
  // A sprint with no working days (all holidays) has no meetings either.
  if (sprint.workingDays.length === 0) return [];
  return sortActivitiesByWhen(activities).flatMap((activity) => {
    const cell = activity.hours[person.level];
    if (!cell || !appliesToTrack(activity, person.track)) return [];
    const hours = cellHours(cell, sprint, teamMembers);
    return hours > 0 ? [{ activity, cell, hours }] : [];
  });
};

/**
 * Hours each activity takes from one person this sprint (activities that do not apply are left out).
 * @param teamMembers - Leveled home members of the squad, managers excluded (used by "per team member" cells).
 */
export const reservedHoursByActivity = (
  person: CapacityPerson,
  activities: readonly ReservedActivity[],
  sprint: CapacitySprint,
  teamMembers: number,
): { activity: ReservedActivity; hours: number }[] =>
  reservedCells(person, activities, sprint, teamMembers).map(({ activity, hours }) => ({ activity, hours }));

/** Total reserved hours of one person this sprint. */
export const reservedHours = (
  person: CapacityPerson,
  activities: readonly ReservedActivity[],
  sprint: CapacitySprint,
  teamMembers: number,
): number =>
  round2(
    reservedHoursByActivity(person, activities, sprint, teamMembers).reduce((sum, row) => sum + row.hours, 0),
  );

/** Reserved hours per level for a person with no track (only "All" activities): the "by level" summary. */
export const reservedHoursPerLevel = (
  activities: readonly ReservedActivity[],
  sprint: CapacitySprint,
  teamMembers: number,
): Record<CapacityLevel, number> =>
  Object.fromEntries(
    CAPACITY_LEVELS.map((level) => [level, reservedHours({ level, track: null }, activities, sprint, teamMembers)]),
  ) as Record<CapacityLevel, number>;

/**
 * How one person's reserved hours fall on each working day.
 * Planning-day activities go on the planning day, daily ones on every other working day, last-day ones on the
 * last working day, 1-1-day ones on the person's 1-1 day (a manager's per-team-member hours on each member's day),
 * and the rest is spread evenly over the working days except the planning day.
 * The day totals add up to `reservedHours`; a day can exceed the hours per day (the caller caps it).
 * @returns Hours per working day, keyed by date.
 */
export const reservedHoursPerDay = (
  person: CapacityPerson,
  activities: readonly ReservedActivity[],
  sprint: CapacitySprint,
  teamMembers: number,
  /** Keep exact values (for sums); days are rounded to 2 decimals otherwise. */
  exact = false,
): Record<string, number> => {
  const perDay: Record<string, number> = Object.fromEntries(sprint.workingDays.map((day) => [day, 0]));
  const byDay = reservedActivitiesPerDay(person, activities, sprint, teamMembers);
  for (const day of sprint.workingDays) {
    for (const item of byDay[day]) perDay[day] += item.hours;
    if (!exact) perDay[day] = round2(perDay[day]);
  }
  return perDay;
};

/**
 * The working days an activity falls on: the planning day, the last day, its chosen day (a day past the sprint
 * end becomes the last day), the person's 1-1 day (per-team-member hours: one entry per member on that member's
 * 1-1 day, so a day can repeat), or (daily and spread activities, and planning-day ones in a sprint without a
 * planning day) every working day except the planning day. The activity's hours are shared evenly over the entries.
 */
const activityDays = (
  { when, day }: Pick<ReservedActivity, "when" | "day">,
  cell: LevelHours,
  sprint: CapacitySprint,
  person: CapacityPerson,
  teamMembers: number,
): readonly string[] => {
  if (sprint.workingDays.length === 0) return [];
  if (when === "planningDay" && sprint.workingDays.includes(sprint.planningDay)) return [sprint.planningDay];
  if (when === "lastDay") return [sprint.workingDays[sprint.workingDays.length - 1]];
  if (when === "oneDay") return [sprint.workingDays[Math.min(Math.max(1, day ?? 1), sprint.workingDays.length) - 1]];
  if (when === "personDay") {
    const memberDays =
      cell.per === "teamMember" ? (person.teamOneToOneDays ?? Array.from({ length: teamMembers }, () => null)) : null;
    const days = (memberDays ?? [person.oneToOneDay ?? null]).flatMap((number) => oneToOneDayOf(sprint, number) ?? []);
    if (days.length > 0) return days;
  }
  const others = daysExceptPlanning(sprint);
  return others.length > 0 ? others : sprint.workingDays;
};

/** One activity's hours on one working day. */
export type DayActivity = { name: string; when: ActivityWhen; hours: number };

/**
 * Which activities fall on each working day and for how long (the activity's sprint hours split evenly over its
 * days). Values are exact; the hours of a day add up to that day in reservedHoursPerDay.
 * @returns The activities of each working day, keyed by date, in the order of the activity list.
 */
export const reservedActivitiesPerDay = (
  person: CapacityPerson,
  activities: readonly ReservedActivity[],
  sprint: CapacitySprint,
  teamMembers: number,
): Record<string, DayActivity[]> => {
  const byDay: Record<string, DayActivity[]> = Object.fromEntries(sprint.workingDays.map((day) => [day, []]));
  for (const { activity, cell, hours } of reservedCells(person, activities, sprint, teamMembers)) {
    const days = activityDays(activity, cell, sprint, person, teamMembers);
    // A day that repeats (several team members' 1-1s) gets one entry with their hours added up.
    const hoursByDay = new Map<string, number>();
    for (const day of days) hoursByDay.set(day, (hoursByDay.get(day) ?? 0) + hours / days.length);
    for (const [day, dayHours] of hoursByDay) byDay[day].push({ name: activity.name, when: activity.when, hours: dayHours });
  }
  return byDay;
};

/** One activity's share of a person's reserved hours this sprint. */
export type ReservedActivityShare = {
  name: string;
  when: ActivityWhen;
  /** Hours the activity takes this sprint. */
  hours: number;
  /** Hours that fall on the person's days off (dropped: no meetings on a day off). */
  droppedForDaysOff: number;
  /** hours − droppedForDaysOff: what counts as reserved. */
  counted: number;
  /** Working days the activity falls on this sprint (each day once). */
  days: number;
  /** Of those, the days the person works (not off). */
  daysWorked: number;
  /** The day, when the activity falls on one day only. */
  date?: string;
};

/**
 * Each activity's reserved hours for one person, minus the part that falls on their days off, placed on the days
 * as reservedHoursPerDay places them. The counted hours add up to the person's reserved hours on the Capacity page.
 * Values are exact (not rounded); round them for display.
 */
export const reservedSharesOnWorkedDays = (
  person: CapacityPerson,
  activities: readonly ReservedActivity[],
  sprint: CapacitySprint,
  teamMembers: number,
  daysOff: ReadonlySet<string>,
): ReservedActivityShare[] => {
  if (sprint.workingDays.length === 0) return [];
  return reservedCells(person, activities, sprint, teamMembers).map(({ activity, cell, hours }) => {
    const entries = activityDays(activity, cell, sprint, person, teamMembers);
    const days = [...new Set(entries)];
    const offEntries = entries.filter((day) => daysOff.has(day)).length;
    const droppedForDaysOff = hours * (offEntries / entries.length);
    return {
      name: activity.name,
      when: activity.when,
      hours,
      droppedForDaysOff,
      counted: hours - droppedForDaysOff,
      days: days.length,
      daysWorked: days.filter((day) => !daysOff.has(day)).length,
      ...(days.length === 1 ? { date: days[0] } : {}),
    };
  });
};

/** A person's numbers for the sprint. */
export type PersonCapacity = {
  available: number;
  reserved: number;
  vacation: number;
  jira: number;
  /** Planner estimates of stories Jira does not count yet. */
  planner: number;
  /** Hours of the planning days (worked) not taken by meetings: the board books no story work on them. */
  noTask: number;
  /** What is left for story work; never below 0. */
  remaining: number;
  /** Reserved + vacation + planner + Jira hours above what is available. */
  overCapacity: number;
  /** Raised when nothing is left (remaining is 0). */
  flagged: boolean;
};

/**
 * Remaining = max(0, available − reserved − vacation − planning-day hours with no story work − planner − Jira);
 * anything beyond goes to over capacity. Someone off the whole sprint is not flagged (they have nothing to plan).
 * @param vacationDays - Days off inside the sprint's working days.
 * @param jiraHours - The person's open-sprint Jira estimates (development and testing hours).
 */
export const personCapacity = (
  sprint: CapacitySprint,
  reserved: number,
  vacationDays: number,
  jiraHours: number,
  /** Planner estimates of stories Jira does not count yet (never the same story twice). */
  plannerHours = 0,
  /** Hours of the worked planning days not taken by meetings (no story work on those days). */
  noTaskHours = 0,
): PersonCapacity => {
  const available = round2(sprint.hoursPerDay * sprint.workingDays.length);
  const vacation = round2(vacationDays * sprint.hoursPerDay);
  const jira = round2(jiraHours);
  const planner = round2(plannerHours);
  const noTask = round2(noTaskHours);
  const used = reserved + vacation + noTask + jira + planner;
  const remaining = round2(Math.max(0, available - used));
  return {
    available,
    reserved: round2(reserved),
    vacation,
    jira,
    planner,
    noTask,
    remaining,
    overCapacity: round2(Math.max(0, used - available)),
    // Under 3 minutes left counts as nothing left; a person off the whole sprint is not flagged.
    flagged: remaining < 0.05 && vacation < available,
  };
};
