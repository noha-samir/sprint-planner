/**
 * Board-save checks for people who may edit stories but not run the sprint (editors).
 * Sprint dates and settings, holidays, Mark Progress and buffer hours belong to the squad's EM
 * or a super admin; the UI hides those controls, and this keeps the API in line with it.
 */

export type StoredSprintState = {
  config: {
    sprintStartDate: string;
    planningSunday: string;
    sprintEndDate: string | null;
    sprintWorkingDays: number;
    hoursPerDay: number;
    workdayStartHour: number | null;
    releaseStrategy: string;
    replanAsOf: string | null;
  } | null;
  holidays: string[];
  meta: { replanAsOf: string | null; uatTrackingEnabled: boolean } | null;
  bufferByTaskId: Map<string, number>;
};

export type IncomingSprintState = {
  config: {
    sprintStartDate: string;
    planningSunday: string;
    sprintEndDate: string | null;
    sprintWorkingDays: number;
    hoursPerDay: number;
    workdayStartHour: number | null;
    releaseStrategy: string;
    replanAsOf: string | null;
  };
  holidays: string[];
  metaReplanAsOf: string | null;
  tasks: Array<{ id: string; bufferHours: number }>;
};

const sameDates = (a: string[], b: string[]) => {
  const left = [...new Set(a)].sort();
  const right = [...new Set(b)].sort();
  return left.length === right.length && left.every((value, index) => value === right[index]);
};

/** Shared values a squad's new sprint takes (see SprintSettings). */
export type SharedSprintValues = { hoursPerDay: number; workdayStartHour: number; holidays: string[] };

/**
 * What an engineering manager's save would change that only a super admin may change:
 * the squad's release ordering, and hours per day, workday start and holidays (a new sprint, with a new start
 * date, may take the shared values). Empty when allowed. Sprint dates, length, Mark Progress and buffer are the EM's.
 */
export const sharedSettingsViolations = (
  stored: StoredSprintState,
  next: IncomingSprintState,
  shared: SharedSprintValues,
): string[] => {
  const config = stored.config;
  if (!config) return [];
  const violations = next.config.releaseStrategy !== config.releaseStrategy ? ["release ordering"] : [];
  const keepsStored =
    next.config.hoursPerDay === config.hoursPerDay &&
    (config.workdayStartHour == null || next.config.workdayStartHour === config.workdayStartHour) &&
    sameDates(next.holidays, stored.holidays);
  if (keepsStored) return violations;
  const newSprint = next.config.sprintStartDate !== config.sprintStartDate;
  const takesShared =
    next.config.hoursPerDay === shared.hoursPerDay &&
    next.config.workdayStartHour === shared.workdayStartHour &&
    sameDates(next.holidays, shared.holidays);
  return newSprint && takesShared
    ? violations
    : [...violations, "hours per day, workday start or holidays (shared sprint settings)"];
};

/**
 * What an editor's save would change that only the EM or a super admin may change.
 * Empty when the save is allowed. A first save of a new squad (nothing stored yet) is allowed.
 */
export const sprintLifecycleViolations = (
  stored: StoredSprintState,
  next: IncomingSprintState,
): string[] => {
  const violations: string[] = [];
  const config = stored.config;
  if (config) {
    const settingsChanged =
      next.config.sprintStartDate !== config.sprintStartDate ||
      next.config.planningSunday !== config.planningSunday ||
      next.config.sprintEndDate !== config.sprintEndDate ||
      next.config.sprintWorkingDays !== config.sprintWorkingDays ||
      next.config.hoursPerDay !== config.hoursPerDay ||
      // A missing stored value may be filled in by the app's own default.
      (config.workdayStartHour != null && next.config.workdayStartHour !== config.workdayStartHour) ||
      next.config.releaseStrategy !== config.releaseStrategy;
    if (settingsChanged) violations.push("sprint dates or settings");
    if (!sameDates(next.holidays, stored.holidays)) violations.push("holidays");

    // Mark Progress moves the re-plan time. The app may fill it in once on its own,
    // only when progress tracking was already on and no time was stored yet.
    const storedReplan = stored.meta?.replanAsOf ?? config.replanAsOf;
    const replanChanged =
      (next.metaReplanAsOf !== storedReplan || next.config.replanAsOf !== config.replanAsOf) &&
      !(storedReplan == null && stored.meta?.uatTrackingEnabled);
    if (replanChanged && (next.metaReplanAsOf != null || next.config.replanAsOf != null)) {
      violations.push("Mark Progress");
    }
  }

  const bufferChanged = next.tasks.some(
    (task) => (stored.bufferByTaskId.get(task.id) ?? 0) !== task.bufferHours,
  );
  if (bufferChanged) violations.push("buffer hours");
  return violations;
};
