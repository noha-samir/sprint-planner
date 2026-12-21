/**
 * The Capacity page's numbers for one squad: each home person's reserved, vacation and Jira hours against the
 * sprint (with lent hours on other squads), borrowed people's hours here, and squad totals.
 */
import type { PersonTitle } from "@/lib/access/personTitle";
import { expandDateRange } from "@/lib/planner/personCapacity";
import {
  dateKey,
  effectiveHoursPerDay,
  getSprintSlotCalendarDays,
  isPlanningDay,
  weekendDaysOf,
} from "@/lib/scheduler/calendar";
import type { Config } from "@/lib/scheduler/types";
import { isManagerLevel, type CapacityLevel, type ReservedActivity } from "./activities";
import type { PlannerPersonHours, PlannerStoryHours } from "./plannerHours";
import {
  noTaskDaysOf,
  personCapacity,
  reservedActivitiesPerDay,
  reservedHours,
  reservedHoursPerDay,
  reservedSharesOnWorkedDays,
  titleLeftOutOfCapacity,
  trackFromTitle,
  type CapacityPerson,
  type CapacitySprint,
  type DayActivity,
  type PersonCapacity,
  type ReservedActivityShare,
} from "./capacity";

/**
 * The sprint as the Capacity page counts it: every weekday in the sprint window except public holidays.
 * Planning days are working days here (sprint planning fills the first), but the board books no story work on them,
 * so what their meetings leave is not free for tasks. A sprint longer than two weeks has a planning day every 14 days.
 */
export const capacitySprintFromConfig = (config: Config): CapacitySprint => {
  const workingDays = getSprintSlotCalendarDays(config).filter((day) => !config.extraHolidays.includes(dateKey(day)));
  const planningDays = workingDays.filter((day) => isPlanningDay(day, config)).map((day) => dateKey(day));
  return {
    workingDays: workingDays.map((day) => dateKey(day)),
    planningDay: planningDays[0] ?? "",
    hoursPerDay: effectiveHoursPerDay(config),
    noTaskDays: planningDays,
    weekendDays: weekendDaysOf(config),
  };
};

/** A person as the squad roster gives them. */
export type CapacityRosterPerson = {
  accountId: string;
  name: string;
  borrowed: boolean;
  headerOnly?: boolean;
  removed?: boolean;
  homeSquadName: string;
  accessTitle: PersonTitle | null;
  level?: CapacityLevel | null;
  /** 1-1 day: working day number of the sprint (1 = first) set by the EM; null or left out = the default day. */
  oneToOneDay?: number | null;
  vacations: Array<{ id: string; startDate: string; endDate: string }>;
  /** Home people: hours given to squads that borrow them (taken off their story hours on the board here). */
  lentHours?: number;
  /** Borrowed people: their home squad's days off. */
  homeVacations?: Array<{ startDate: string; endDate: string }>;
  /** Borrowed people: the hours this squad was given (0 = not set: full days). */
  joinedHours?: number;
};

/** Hours a squad's home person has on a squad that borrows them. */
export type LentHours = { squadId: string; squadName: string; hoursByAccount: Record<string, number> };

export type HomeCapacityRow = {
  accountId: string;
  name: string;
  title: PersonTitle | null;
  level: CapacityLevel | null;
  track: ReturnType<typeof trackFromTitle>;
  /** The 1-1 day the EM chose (working day number, 1 = first); null = the default day. */
  oneToOneDay: number | null;
  vacationDays: number;
  /** Jira hours on this squad (0 for managers). */
  jiraHere: number;
  /** True for engineering managers and senior EMs: only reserved activities count, not Jira or planner estimates. */
  jiraIgnored: boolean;
  /** Planner estimates on this squad's board for stories Jira does not count yet (0 for managers). */
  plannerHere: number;
  /** The stories behind plannerHere. */
  plannerStories: PlannerStoryHours[];
  /** Jira hours on other squads, per squad. */
  lent: Array<{ squadName: string; hours: number }>;
  /** Null when the person needs a level (not counted). */
  capacity: PersonCapacity | null;
  /** Each reserved activity's hours for this person (empty without a level). */
  reservedBreakdown: ReservedActivityShare[];
  /** Each working day of the sprint for this person: meetings and free hours (empty without a level). */
  days: CapacityDay[];
};

/** One working day of one person: their activities that day and the hours left for tasks. */
export type CapacityDay = {
  date: string;
  /** The day's working hours. */
  hours: number;
  off: boolean;
  planning: boolean;
  /** A planning day: no story work on the board (what meetings leave is not free for tasks). */
  noTask: boolean;
  last: boolean;
  /** Activities that day, rounded (empty on a day off). */
  activities: DayActivity[];
  /** Activity hours that day (0 on a day off); exact, so the days add up (round for display). */
  meetings: number;
  /** Hours left for tasks that day (0 on a day off or a planning day, never below 0); exact. */
  free: number;
};

export type BorrowedCapacityRow = { accountId: string; name: string; homeSquadName: string; jiraHere: number; plannerHere: number };

export type SquadCapacityTotals = {
  members: number;
  available: number;
  reserved: number;
  vacation: number;
  jira: number;
  planner: number;
  noTask: number;
  remaining: number;
  overCapacity: number;
  flagged: number;
  needsLevel: number;
};

export type SquadCapacity = {
  sprint: CapacitySprint;
  rows: HomeCapacityRow[];
  borrowed: BorrowedCapacityRow[];
  totals: SquadCapacityTotals;
  /** Leveled home members other than engineering managers (used for "per team member" hours). */
  teamMembers: number;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Days off that fall on the sprint's working days (each day once). */
const vacationDaysInSprint = (sprint: CapacitySprint, vacations: CapacityRosterPerson["vacations"]): Set<string> => {
  const days = new Set(sprint.workingDays);
  const off = new Set(vacations.flatMap((range) => expandDateRange(range.startDate, range.endDate)));
  return new Set([...off].filter((day) => days.has(day)));
};

/**
 * A person's working days off after the sprint's last working day (each day once, sorted). The Capacity page does not
 * count them yet; they count once a new sprint covers them. Days off before the sprint are history and left out.
 * @param isWorkingDay - The squad's working-day rule (weekends and public holidays are not days off).
 */
export const daysOffAfterSprint = (
  sprint: CapacitySprint,
  vacations: ReadonlyArray<{ startDate: string; endDate: string }>,
  isWorkingDay: (day: string) => boolean,
): string[] => {
  const lastDay = sprint.workingDays[sprint.workingDays.length - 1];
  if (!lastDay) return [];
  const off = new Set(vacations.flatMap((range) => expandDateRange(range.startDate, range.endDate)));
  return [...off].filter((day) => day > lastDay && isWorkingDay(day)).sort();
};

/**
 * Reserved hours of one person on the days they work: a day off also drops that day's meetings, so a day off never
 * costs more than one day.
 */
const reservedOnWorkedDays = (
  person: CapacityPerson,
  activities: readonly ReservedActivity[],
  sprint: CapacitySprint,
  teamMembers: number,
  daysOff: ReadonlySet<string>,
): number => {
  if (daysOff.size === 0) return reservedHours(person, activities, sprint, teamMembers);
  const shares = reservedSharesOnWorkedDays(person, activities, sprint, teamMembers, daysOff);
  return Math.max(0, round2(shares.reduce((sum, share) => sum + share.counted, 0)));
};

/** Each working day of one person: their activities and what is left for tasks. */
const capacityDays = (
  person: CapacityPerson,
  activities: readonly ReservedActivity[],
  sprint: CapacitySprint,
  teamMembers: number,
  daysOff: ReadonlySet<string>,
): CapacityDay[] => {
  const byDay = reservedActivitiesPerDay(person, activities, sprint, teamMembers);
  const lastDay = sprint.workingDays[sprint.workingDays.length - 1];
  const noTaskDays = new Set(noTaskDaysOf(sprint));
  return sprint.workingDays.map((date) => {
    const off = daysOff.has(date);
    const noTask = noTaskDays.has(date);
    const dayActivities = off ? [] : byDay[date];
    const meetings = dayActivities.reduce((sum, item) => sum + item.hours, 0);
    return {
      date,
      hours: sprint.hoursPerDay,
      off,
      planning: date === sprint.planningDay,
      noTask,
      last: date === lastDay,
      activities: dayActivities.map((item) => ({ ...item, hours: round2(item.hours) })),
      meetings,
      free: off || noTask ? 0 : Math.max(0, sprint.hoursPerDay - meetings),
    };
  });
};

/** The breakdown shown under a person's reserved hours, rounded for display. */
const reservedBreakdown = (shares: ReservedActivityShare[]): ReservedActivityShare[] =>
  shares.map((share) => ({
    ...share,
    hours: round2(share.hours),
    droppedForDaysOff: round2(share.droppedForDaysOff),
    counted: round2(share.counted),
  }));

/**
 * Build the squad's capacity rows and totals.
 * @param people - The squad roster (home and borrowed people).
 * @param jiraHere - This squad's Jira hours per account (empty before the first read).
 * @param lent - Home people's Jira hours on the squads that borrow them.
 * @param planner - Planner estimates per roster name (stories Jira does not count yet); see plannerHoursByPerson.
 */
export const buildSquadCapacity = (
  sprint: CapacitySprint,
  people: readonly CapacityRosterPerson[],
  activities: readonly ReservedActivity[],
  jiraHere: Readonly<Record<string, number>>,
  lent: readonly LentHours[],
  planner: Readonly<Record<string, PlannerPersonHours>> = {},
): SquadCapacity => {
  const home = people.filter(
    (person) => !person.borrowed && !person.headerOnly && !person.removed && !titleLeftOutOfCapacity(person.accessTitle),
  );
  const team = home.filter((person) => person.level && !isManagerLevel(person.level));
  const teamMembers = team.length;
  const teamOneToOneDays = team.map((person) => person.oneToOneDay ?? null);

  const rows: HomeCapacityRow[] = home
    .map((person) => {
      const level = person.level ?? null;
      const track = trackFromTitle(person.accessTitle);
      const oneToOneDay = person.oneToOneDay ?? null;
      const daysOff = vacationDaysInSprint(sprint, person.vacations);
      const vacationDays = daysOff.size;
      const jiraIgnored = isManagerLevel(level);
      const here = jiraIgnored ? 0 : round2(jiraHere[person.accountId] ?? 0);
      const lentRows = jiraIgnored
        ? []
        : lent
            .map((squad) => ({ squadName: squad.squadName, hours: round2(squad.hoursByAccount[person.accountId] ?? 0) }))
            .filter((row) => row.hours > 0);
      const lentTotal = lentRows.reduce((sum, row) => sum + row.hours, 0);
      const plannerRow = jiraIgnored ? undefined : planner[person.name];
      const plannerHere = round2(plannerRow?.hours ?? 0);
      const who: CapacityPerson | null = level ? { level, track, oneToOneDay, teamOneToOneDays } : null;
      const days = who ? capacityDays(who, activities, sprint, teamMembers, daysOff) : [];
      // What meetings leave on a worked planning day is not free for tasks (the board books no story work there).
      const noTaskHours = days
        .filter((day) => day.noTask && !day.off)
        .reduce((sum, day) => sum + Math.max(0, day.hours - day.meetings), 0);
      const capacity = who
        ? personCapacity(
            sprint,
            reservedOnWorkedDays(who, activities, sprint, teamMembers, daysOff),
            vacationDays,
            here + lentTotal,
            plannerHere,
            noTaskHours,
          )
        : null;
      const breakdown = who
        ? reservedBreakdown(reservedSharesOnWorkedDays(who, activities, sprint, teamMembers, daysOff))
        : [];
      return { accountId: person.accountId, name: person.name, title: person.accessTitle, level, track, oneToOneDay, vacationDays, jiraHere: here, jiraIgnored, plannerHere, plannerStories: plannerRow?.stories ?? [], lent: lentRows, capacity, reservedBreakdown: breakdown, days };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const borrowed = people
    .filter((person) => person.borrowed && !person.removed)
    .map((person) => ({
      accountId: person.accountId,
      name: person.name,
      homeSquadName: person.homeSquadName,
      jiraHere: round2(jiraHere[person.accountId] ?? 0),
      plannerHere: round2(planner[person.name]?.hours ?? 0),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const counted = rows.flatMap((row) => (row.capacity ? [row.capacity] : []));
  const sum = (pick: (row: PersonCapacity) => number) => round2(counted.reduce((total, row) => total + pick(row), 0));
  return {
    sprint,
    rows,
    borrowed,
    teamMembers,
    totals: {
      members: counted.length,
      available: sum((row) => row.available),
      reserved: sum((row) => row.reserved),
      vacation: sum((row) => row.vacation),
      jira: sum((row) => row.jira),
      planner: sum((row) => row.planner),
      noTask: sum((row) => row.noTask),
      remaining: sum((row) => row.remaining),
      overCapacity: sum((row) => row.overCapacity),
      flagged: counted.filter((row) => row.flagged).length,
      needsLevel: rows.length - counted.length,
    },
  };
};

/**
 * Story-work hours each person has on each sprint day: the day's hours minus their reserved activities on that day,
 * keyed by roster name. Only people with a level (home or borrowed) get a calendar; the rest keep full days.
 * Planning days are left out: the board treats them as all meetings (no story work).
 * Home people lent to other squads lose the lent hours, and borrowed people get only the hours this squad was given
 * (when set), both shared over their working days in proportion to each day's free hours.
 */
export const storyHoursByPerson = (
  sprint: CapacitySprint,
  people: readonly CapacityRosterPerson[],
  activities: readonly ReservedActivity[],
): Record<string, Record<string, number>> => {
  const counted = (person: CapacityRosterPerson) =>
    !person.headerOnly && !person.removed && !titleLeftOutOfCapacity(person.accessTitle) && Boolean(person.level);
  const team = people.filter((person) => !person.borrowed && counted(person) && !isManagerLevel(person.level));
  const teamMembers = team.length;
  const teamOneToOneDays = team.map((person) => person.oneToOneDay ?? null);
  const noTask = new Set(noTaskDaysOf(sprint));
  const result: Record<string, Record<string, number>> = {};
  for (const person of people) {
    if (!counted(person) || !person.level) continue;
    const who: CapacityPerson = {
      level: person.level,
      track: trackFromTitle(person.accessTitle),
      oneToOneDay: person.oneToOneDay ?? null,
      teamOneToOneDays,
    };
    const reserved = reservedHoursPerDay(who, activities, sprint, teamMembers, true);
    const ranges = person.borrowed ? (person.homeVacations ?? []) : person.vacations;
    const off = new Set(ranges.flatMap((range) => expandDateRange(range.startDate, range.endDate)));
    const free: Record<string, number> = {};
    for (const day of sprint.workingDays) {
      if (noTask.has(day)) continue;
      free[day] = Math.max(0, sprint.hoursPerDay - (reserved[day] ?? 0));
    }
    const workedTotal = Object.entries(free).reduce((sum, [day, hours]) => sum + (off.has(day) ? 0 : hours), 0);
    const target = person.borrowed
      ? (person.joinedHours ?? 0) > 0
        ? Math.min(workedTotal, person.joinedHours ?? 0)
        : workedTotal
      : Math.max(0, workedTotal - (person.lentHours ?? 0));
    const scale = workedTotal > 0 ? target / workedTotal : 0;
    result[person.name] = Object.fromEntries(Object.entries(free).map(([day, hours]) => [day, round2(hours * scale)]));
  }
  return result;
};
