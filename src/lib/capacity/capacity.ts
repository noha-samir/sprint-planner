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
): { activity: ReservedActivity; hours: number }[] => {
  // A sprint with no working days (all holidays) has no meetings either.
  if (sprint.workingDays.length === 0) return [];
  return sortActivitiesByWhen(activities).flatMap((activity) => {
    const cell = activity.hours[person.level];
    if (!cell || !appliesToTrack(activity, person.track)) return [];
    const hours = cellHours(cell, sprint, teamMembers);
    return hours > 0 ? [{ activity, hours }] : [];
  });
};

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
 * last working day, and the rest is spread evenly over the working days except the planning day.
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
 * end becomes the last day), or (daily and spread activities, and planning-day ones in a sprint without a planning
 * day) every working day except the planning day.
 */
const activityDays = ({ when, day }: Pick<ReservedActivity, "when" | "day">, sprint: CapacitySprint): readonly string[] => {
  if (sprint.workingDays.length === 0) return [];
  if (when === "planningDay" && sprint.workingDays.includes(sprint.planningDay)) return [sprint.planningDay];
  if (when === "lastDay") return [sprint.workingDays[sprint.workingDays.length - 1]];
  if (when === "oneDay") return [sprint.workingDays[Math.min(Math.max(1, day ?? 1), sprint.workingDays.length) - 1]];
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
  for (const { activity, hours } of reservedHoursByActivity(person, activities, sprint, teamMembers)) {
    const days = activityDays(activity, sprint);
    for (const day of days) byDay[day].push({ name: activity.name, when: activity.when, hours: hours / days.length });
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
  /** Working days the activity falls on this sprint. */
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
  return reservedHoursByActivity(person, activities, sprint, teamMembers).map(({ activity, hours }) => {
    const days = activityDays(activity, sprint);
    const daysWorked = days.filter((day) => !daysOff.has(day)).length;
    const droppedForDaysOff = hours * ((days.length - daysWorked) / days.length);
    return {
      name: activity.name,
      when: activity.when,
      hours,
      droppedForDaysOff,
      counted: hours - droppedForDaysOff,
      days: days.length,
      daysWorked,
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
