/**
 * The Capacity page's numbers for one squad: each home person's reserved, vacation and Jira hours against the
 * sprint (with lent hours on other squads), borrowed people's hours here, and squad totals.
 */
import type { PersonTitle } from "@/lib/access/personTitle";
import { expandDateRange } from "@/lib/planner/personCapacity";
import { dateKey, effectiveHoursPerDay, getSprintSlotCalendarDays, isPlanningDay } from "@/lib/scheduler/calendar";
import type { Config } from "@/lib/scheduler/types";
import { isManagerLevel, type CapacityLevel, type ReservedActivity } from "./activities";
import type { PlannerPersonHours, PlannerStoryHours } from "./plannerHours";
import {
  personCapacity,
  reservedActivitiesPerDay,
  reservedHours,
  reservedHoursPerDay,
  reservedSharesOnWorkedDays,
  titleLeftOutOfCapacity,
  trackFromTitle,
  type CapacitySprint,
  type DayActivity,
  type PersonCapacity,
  type ReservedActivityShare,
} from "./capacity";

/**
 * The sprint as the Capacity page counts it: every weekday in the sprint window except public holidays.
 * The planning day is a working day here; sprint planning fills it.
 */
export const capacitySprintFromConfig = (config: Config): CapacitySprint => {
  const workingDays = getSprintSlotCalendarDays(config).filter((day) => !config.extraHolidays.includes(dateKey(day)));
  const planning = workingDays.find((day) => isPlanningDay(day, config));
  return {
    workingDays: workingDays.map((day) => dateKey(day)),
    planningDay: planning ? dateKey(planning) : "",
    hoursPerDay: effectiveHoursPerDay(config),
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
  vacations: Array<{ id: string; startDate: string; endDate: string }>;
};

/** Hours a squad's home person has on a squad that borrows them. */
export type LentHours = { squadId: string; squadName: string; hoursByAccount: Record<string, number> };

export type HomeCapacityRow = {
  accountId: string;
  name: string;
  title: PersonTitle | null;
  level: CapacityLevel | null;
  track: ReturnType<typeof trackFromTitle>;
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
  last: boolean;
  /** Activities that day, rounded (empty on a day off). */
  activities: DayActivity[];
  /** Activity hours that day (0 on a day off); exact, so the days add up (round for display). */
  meetings: number;
  /** Hours left for tasks that day (0 on a day off, never below 0); exact, so the days add up to the hours left. */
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
 * Reserved hours of one person on the days they work: a day off also drops that day's meetings, so a day off never
 * costs more than one day.
 */
const reservedOnWorkedDays = (
  person: { level: CapacityLevel; track: ReturnType<typeof trackFromTitle> },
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
  person: { level: CapacityLevel; track: ReturnType<typeof trackFromTitle> },
  activities: readonly ReservedActivity[],
  sprint: CapacitySprint,
  teamMembers: number,
  daysOff: ReadonlySet<string>,
): CapacityDay[] => {
  const byDay = reservedActivitiesPerDay(person, activities, sprint, teamMembers);
  const lastDay = sprint.workingDays[sprint.workingDays.length - 1];
  return sprint.workingDays.map((date) => {
    const off = daysOff.has(date);
    const dayActivities = off ? [] : byDay[date];
    const meetings = dayActivities.reduce((sum, item) => sum + item.hours, 0);
    return {
      date,
      hours: sprint.hoursPerDay,
      off,
      planning: date === sprint.planningDay,
      last: date === lastDay,
      activities: dayActivities.map((item) => ({ ...item, hours: round2(item.hours) })),
      meetings,
      free: off ? 0 : Math.max(0, sprint.hoursPerDay - meetings),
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
  const teamMembers = home.filter((person) => person.level && !isManagerLevel(person.level)).length;

  const rows: HomeCapacityRow[] = home
    .map((person) => {
      const level = person.level ?? null;
      const track = trackFromTitle(person.accessTitle);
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
      const capacity = level
        ? personCapacity(sprint, reservedOnWorkedDays({ level, track }, activities, sprint, teamMembers, daysOff), vacationDays, here + lentTotal, plannerHere)
        : null;
      const breakdown = level
        ? reservedBreakdown(reservedSharesOnWorkedDays({ level, track }, activities, sprint, teamMembers, daysOff))
        : [];
      const days = level ? capacityDays({ level, track }, activities, sprint, teamMembers, daysOff) : [];
      return { accountId: person.accountId, name: person.name, title: person.accessTitle, level, track, vacationDays, jiraHere: here, jiraIgnored, plannerHere, plannerStories: plannerRow?.stories ?? [], lent: lentRows, capacity, reservedBreakdown: breakdown, days };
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
 * The planning day is left out: the board treats it as all meetings (no story work).
 */
export const storyHoursByPerson = (
  sprint: CapacitySprint,
  people: readonly CapacityRosterPerson[],
  activities: readonly ReservedActivity[],
): Record<string, Record<string, number>> => {
  const counted = (person: CapacityRosterPerson) =>
    !person.headerOnly && !person.removed && !titleLeftOutOfCapacity(person.accessTitle) && Boolean(person.level);
  const teamMembers = people.filter(
    (person) => !person.borrowed && counted(person) && !isManagerLevel(person.level),
  ).length;
  const result: Record<string, Record<string, number>> = {};
  for (const person of people) {
    if (!counted(person) || !person.level) continue;
    const reserved = reservedHoursPerDay({ level: person.level, track: trackFromTitle(person.accessTitle) }, activities, sprint, teamMembers);
    const days: Record<string, number> = {};
    for (const day of sprint.workingDays) {
      if (day === sprint.planningDay) continue;
      days[day] = Math.max(0, round2(sprint.hoursPerDay - (reserved[day] ?? 0)));
    }
    result[person.name] = days;
  }
  return result;
};
