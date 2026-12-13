import type { Config } from "./types";

/**
 * Development (story) hours in a working day when the shared settings don't say otherwise.
 * The rest of the day is preparations: breaks, meetings, planning and stand-ups.
 */
export const DEFAULT_DEV_HOURS_PER_DAY = 6;

/** Development hours a day, kept between 0 and the hours in the day. */
const devHoursInDay = (hoursPerDay: number, devHoursPerDay: number): number =>
  Math.max(0, Math.min(hoursPerDay, devHoursPerDay));

/** Preparation hours a day: whatever of the day is not development. */
const prepHoursInDay = (hoursPerDay: number, devHoursPerDay: number): number =>
  Math.max(0, hoursPerDay - devHoursInDay(hoursPerDay, devHoursPerDay));

/** Share of a working day spent on stories (6 of 8 → 0.75). */
export const devHoursRatio = (hoursPerDay: number, devHoursPerDay = DEFAULT_DEV_HOURS_PER_DAY): number =>
  hoursPerDay > 0 ? devHoursInDay(hoursPerDay, devHoursPerDay) / hoursPerDay : 0.75;

/** Share of a working day spent on preparations (2 of 8 → 0.25). */
export const prepHoursRatio = (hoursPerDay: number, devHoursPerDay = DEFAULT_DEV_HOURS_PER_DAY): number =>
  hoursPerDay > 0 ? prepHoursInDay(hoursPerDay, devHoursPerDay) / hoursPerDay : 0.25;

/** Development hours inside a number of assigned (total) hours. */
export const devCapacityFromAssignedHours = (
  assignedOurSquadHours: number,
  hoursPerDay: number,
  devHoursPerDay = DEFAULT_DEV_HOURS_PER_DAY,
): number => assignedOurSquadHours * devHoursRatio(hoursPerDay, devHoursPerDay);

/** Preparation hours inside a number of assigned (total) hours. */
export const prepCapacityFromAssignedHours = (
  assignedOurSquadHours: number,
  hoursPerDay: number,
  devHoursPerDay = DEFAULT_DEV_HOURS_PER_DAY,
): number => assignedOurSquadHours * prepHoursRatio(hoursPerDay, devHoursPerDay);

/** A sprint's capacity split into development and preparation hours per person. */
export const sprintCapacityBreakdown = (
  config: Config,
  sprintWorkingDays: number,
  totalWorkingHours: number,
  devHoursPerDay = DEFAULT_DEV_HOURS_PER_DAY,
) => {
  const devHours = sprintWorkingDays * devHoursInDay(config.hoursPerDay, devHoursPerDay);
  const prepHours = sprintWorkingDays * prepHoursInDay(config.hoursPerDay, devHoursPerDay);
  const devFromAssigned = (assigned: number) =>
    devCapacityFromAssignedHours(assigned, config.hoursPerDay, devHoursPerDay);
  const prepFromAssigned = (assigned: number) =>
    prepCapacityFromAssignedHours(assigned, config.hoursPerDay, devHoursPerDay);
  return {
    sprintWorkingDays,
    hoursPerDay: config.hoursPerDay,
    totalWorkingHours,
    devHours,
    prepHours,
    devFromAssigned,
    prepFromAssigned,
  };
};

/** One-line explanation of how a working day splits into development and preparations. */
export const capacityDayBreakdownCopy = (hoursPerDay: number, devHoursPerDay = DEFAULT_DEV_HOURS_PER_DAY): string =>
  `Each working day = ${hoursPerDay}h total: ${devHoursInDay(hoursPerDay, devHoursPerDay)}h dev (story work) + ${prepHoursInDay(hoursPerDay, devHoursPerDay)}h preparations (meetings, planning, standups).`;
