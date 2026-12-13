import { effectiveIosHours } from "./mobilePlatform";
import { resolveRemainingEffort, type RemainingEffort } from "./remainingEffort";
import {
  isBufferPhaseTaskStatus,
  isExcludedFromSchedule,
  isTestingTaskStatus,
  isUatTaskStatus,
} from "./taskStatus";
import type { Task } from "./types";

export type TaskRemainingOverrides = Pick<
  Task,
  | "remainingFeHours"
  | "remainingBeHours"
  | "remainingAndroidHours"
  | "remainingIosHours"
  | "remainingQcHours"
  | "remainingIntegrationHours"
  | "remainingBufferHours"
>;

/** Statuses that contribute zero hours to people utilization (UAT handoff + shipped/inactive). */
export const isUtilizationExcludedStatus = (status: string): boolean =>
  isExcludedFromSchedule(status) || isUatTaskStatus(status) || isBufferPhaseTaskStatus(status);

/** True when the carry-over wizard asks for remaining dev hours: not excluded and not in testing. */
export const isDevCarryWizardStatus = (status: string): boolean => {
  if (isUtilizationExcludedStatus(status) || isTestingTaskStatus(status)) {
    return false;
  }
  return true;
};

/** True when the carry-over wizard asks for remaining QC hours (testing statuses). */
export const isQcCarryWizardStatus = (status: string): boolean => isTestingTaskStatus(status);

const finiteOverride = (value: number | null | undefined): number | null =>
  value != null && Number.isFinite(value) ? Math.max(0, value) : null;

const pickHours = (override: number | null, estimate: number, fallback: number): number => {
  if (override != null) {
    return Math.max(0, Math.min(estimate, override));
  }
  return fallback;
};

/**
 * Remaining hours per phase for utilization. Uses the task's remaining-hour overrides when set
 * (capped at the estimate), else the replan-based remaining effort. Excluded statuses get zero.
 */
export const resolveUtilizationEffort = (task: Task): RemainingEffort => {
  if (isUtilizationExcludedStatus(task.status)) {
    return {
      feHours: 0,
      beHours: 0,
      androidHours: 0,
      iosHours: 0,
      integrationHours: 0,
      qcHours: 0,
      bufferHours: 0,
    };
  }

  const base = resolveRemainingEffort(task);
  const androidEstimate = task.androidHours ?? 0;
  const iosEstimate = effectiveIosHours(task);

  return {
    feHours: pickHours(finiteOverride(task.remainingFeHours), task.feHours, base.feHours),
    beHours: pickHours(finiteOverride(task.remainingBeHours), task.beHours, base.beHours),
    androidHours: pickHours(finiteOverride(task.remainingAndroidHours), androidEstimate, base.androidHours),
    iosHours: pickHours(finiteOverride(task.remainingIosHours), iosEstimate, base.iosHours),
    integrationHours: pickHours(
      finiteOverride(task.remainingIntegrationHours),
      task.integrationHours,
      base.integrationHours,
    ),
    qcHours: pickHours(finiteOverride(task.remainingQcHours), task.qcHours, base.qcHours),
    bufferHours: pickHours(finiteOverride(task.remainingBufferHours), task.bufferHours ?? 0, base.bufferHours),
  };
};

/** Remaining-hour override fields all set to null. */
export const clearRemainingHourOverrides = (): TaskRemainingOverrides => ({
  remainingFeHours: null,
  remainingBeHours: null,
  remainingAndroidHours: null,
  remainingIosHours: null,
  remainingQcHours: null,
  remainingIntegrationHours: null,
  remainingBufferHours: null,
});

/** Remaining-hour override fields filled from a remaining effort. */
export const remainingOverridesFromEffort = (effort: RemainingEffort): TaskRemainingOverrides => ({
  remainingFeHours: effort.feHours,
  remainingBeHours: effort.beHours,
  remainingAndroidHours: effort.androidHours,
  remainingIosHours: effort.iosHours,
  remainingQcHours: effort.qcHours,
  remainingIntegrationHours: effort.integrationHours,
  remainingBufferHours: effort.bufferHours,
});

/** True when resource insight hides stories in this status (same as utilization-excluded). */
export const isHiddenFromResourceInsight = (status: string): boolean => isUtilizationExcludedStatus(status);
