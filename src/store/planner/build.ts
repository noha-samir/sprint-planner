/** Builds the board state: normalised rows, the schedule, utilisation, and the planner meta (baselines, frozen dates). */
import { schedule } from "@/lib/scheduler/engine";
import {
  computeSprintUtilizationFromTasks,
  computeUtilization,
} from "@/lib/scheduler/utilization";
import {
  mergePlannerMetaPatch,
  PLANNER_META_RULES_VERSION,
  type PlannerMeta,
} from "@/lib/planner/plannerMeta";
import { removeTaskIdFromNeedRemark, TASK_PATCH_KEYS_IGNORED_FOR_REMARK } from "@/lib/planner/pendingMarkProgress";
import { mergeMarkProgressSchedule } from "@/lib/planner/markProgressScope";
import {
  deserializeScheduleResult,
  mergeFrozenScheduleWithFresh,
  serializeScheduleResult,
} from "@/lib/planner/scheduleSnapshot";
import { coerceAssigneeNamesToRoster, coerceAssigneesForRole } from "@/lib/planner/resourceIdentity";
import { isTechnicalTaskIssueType } from "@/lib/planner/taskIssueFilters";
import { collapseTasksByStoryLink } from "@/lib/planner/storyLinkIdentity";
import { activeSprintTasks } from "../taskRules";
import type { Config, Resource, ScheduleResult, Task } from "@/lib/scheduler/types";
import {
  coerceJiraBaselineToRoster,
  normalizeConfig,
  normalizeResourceCapacities,
  normalizeTask,
} from "./normalize";
import type { PlannerState } from "./types";

/** Fields that do not change schedule math — skip full reschedule on patch. */
export const COSMETIC_TASK_PATCH_KEYS = new Set<keyof Task>(TASK_PATCH_KEYS_IGNORED_FOR_REMARK);
export const patchRequiresReschedule = (patch: Partial<Task>): boolean =>
  Object.keys(patch).some((key) => !COSMETIC_TASK_PATCH_KEYS.has(key as keyof Task));

/** Schedule and utilisation for the active sprint's stories. */
export const derive = (tasks: Task[], resources: Resource[], config: Config) => {
  const result = schedule(activeSprintTasks(tasks), resources, config);
  const remainingUtilization = computeUtilization(resources, result, config);
  const sprintUtilization = computeSprintUtilizationFromTasks(tasks, resources, config);
  return { result, remainingUtilization, sprintUtilization };
};

export type BuildPlannerOptions = {
  /** When true, recomputes Cur (UAT/Production) schedule. Defaults to false while UAT tracking is on. */
  rescheduleCur?: boolean;
  /**
   * Keep every row even when story links collide (History restore).
   * Default collapses same-link duplicates on normal builds.
   */
  preserveDuplicateStoryLinks?: boolean;
  /** With rescheduleCur, only these stories take the new Cur dates. */
  markProgressTaskIds?: ReadonlySet<string>;
  /** Schedule on screen before a scoped Mark Progress. Unmarked stories keep these dates. */
  previousSchedule?: ScheduleResult;
};

export const captureCurScheduleMeta = (meta: PlannerMeta, result: ScheduleResult, takenAt: string): PlannerMeta => ({
  ...meta,
  curScheduleSnapshot: serializeScheduleResult(result),
  curScheduleTakenAt: takenAt,
});

export const hasReleaseDates = (result: ScheduleResult) => result.tasks.some((task) => task.releaseDate != null);

/**
 * When estimated baseline exists, UAT tracking turns on — but Mark Progress freeze
 * only works with a Cur snapshot. Seed it from the current schedule so later edits
 * light Mark Progress instead of live-recalculating.
 */
export const seedCurScheduleFreeze = (meta: PlannerMeta, result: ScheduleResult): PlannerMeta => {
  let next = mergePlannerMetaPatch(meta);
  if (!next.uatTrackingEnabled && next.snapshot1TakenAt != null) {
    next = { ...next, uatTrackingEnabled: true };
  }
  if (next.uatTrackingEnabled && !next.curScheduleSnapshot && hasReleaseDates(result)) {
    const takenAt = next.replanAsOf ?? next.curScheduleTakenAt ?? new Date().toISOString();
    next = captureCurScheduleMeta(next, result, takenAt);
  }
  return next;
};

/** Drop removed story ids from the remark list and the dashboard order. */
export const pruneRemovedTaskIdsFromPlannerMeta = (meta: PlannerMeta, removedIds: string[]): PlannerMeta => {
  if (removedIds.length === 0) {
    return meta;
  }
  const drop = new Set(removedIds);
  let next = meta;
  for (const id of removedIds) {
    next = removeTaskIdFromNeedRemark(next, id);
  }
  const dashboardTaskOrder = next.dashboardTaskOrder.filter((id) => !drop.has(id));
  if (dashboardTaskOrder.length === next.dashboardTaskOrder.length) {
    return next;
  }
  return { ...next, dashboardTaskOrder };
};

/** Normalise rows, collapse duplicate story links and compute the schedule. */
export const buildState = (
  tasks: Task[],
  resources: Resource[],
  config: Config,
  options?: Pick<BuildPlannerOptions, "preserveDuplicateStoryLinks">,
) => {
  const normalizedResources = normalizeResourceCapacities(resources, config);
  const normalizedTasks = tasks.map((task) => {
    const normalized = normalizeTask(task);
    const technical = isTechnicalTaskIssueType(normalized.issueType);
    const jira = coerceJiraBaselineToRoster(normalized.jira, normalizedResources, technical);
    if (technical) {
      // Technical Task: Dev hours only — strip FE/BE people; fold leftover BE hours into Dev.
      const feHours =
        normalized.feHours > 0 ? normalized.feHours : Math.max(0, normalized.beHours);
      return {
        ...normalized,
        jira,
        feHours,
        feDevs: [],
        beDevs: [],
        beHours: 0,
        androidDevs: coerceAssigneesForRole(normalized.androidDevs, normalizedResources, ["MO"]),
        iosDevs: coerceAssigneesForRole(normalized.iosDevs, normalizedResources, ["MO"]),
        qcs: coerceAssigneesForRole(normalized.qcs, normalizedResources, ["QC"]),
        productManagers: coerceAssigneeNamesToRoster(
          normalized.productManagers ?? [],
          normalizedResources,
        ),
      };
    }
    return {
      ...normalized,
      jira,
      feDevs: coerceAssigneesForRole(normalized.feDevs, normalizedResources, ["FE"]),
      beDevs: coerceAssigneesForRole(normalized.beDevs, normalizedResources, ["BE"]),
      androidDevs: coerceAssigneesForRole(normalized.androidDevs, normalizedResources, ["MO"]),
      iosDevs: coerceAssigneesForRole(normalized.iosDevs, normalizedResources, ["MO"]),
      qcs: coerceAssigneesForRole(normalized.qcs, normalizedResources, ["QC"]),
      productManagers: coerceAssigneeNamesToRoster(
        normalized.productManagers ?? [],
        normalizedResources,
      ),
    };
  });
  const { tasks: boardTasks, removedIds } = options?.preserveDuplicateStoryLinks
    ? { tasks: normalizedTasks, removedIds: [] as string[] }
    : collapseTasksByStoryLink(normalizedTasks);
  const cfg = normalizeConfig(config);
  return {
    tasks: boardTasks,
    removedDuplicateTaskIds: removedIds,
    resources: normalizedResources,
    config: cfg,
    ...derive(boardTasks, normalizedResources, cfg),
  };
};

export const buildBaselineReleaseMap = (result: ScheduleResult): Record<string, string> => {
  const map: Record<string, string> = {};
  result.tasks.forEach((task) => {
    if (task.releaseDate) {
      map[task.id] = task.releaseDate.toISOString();
    }
  });
  return map;
};

export const ensureEstimatedBaseline = (
  meta: PlannerMeta,
  result: ScheduleResult,
  nowIso: string,
): PlannerMeta => {
  if (meta.estimatedBaselineCapturedAt) {
    return meta;
  }
  if (!hasReleaseDates(result)) {
    return meta;
  }
  return {
    ...meta,
    snapshot1ReleaseByTaskId:
      Object.keys(meta.snapshot1ReleaseByTaskId).length > 0 ? meta.snapshot1ReleaseByTaskId : buildBaselineReleaseMap(result),
    snapshot1TakenAt: meta.snapshot1TakenAt ?? nowIso,
    estimatedBaselineCapturedAt: nowIso,
  };
};

export const runPlannerMetaMigration = (
  meta: PlannerMeta,
  result: ScheduleResult,
  config: Config,
): { plannerMeta: PlannerMeta; config: Config } => {
  if (meta.rulesVersion >= PLANNER_META_RULES_VERSION) {
    return { plannerMeta: meta, config };
  }
  const migrationNow = new Date().toISOString();
  let nextMeta: PlannerMeta = { ...meta, rulesVersion: PLANNER_META_RULES_VERSION };
  let nextConfig = config;

  if (meta.rulesVersion < 2 && nextMeta.uatTrackingEnabled && !nextMeta.curScheduleSnapshot && hasReleaseDates(result)) {
    nextMeta = captureCurScheduleMeta(nextMeta, result, nextMeta.replanAsOf ?? migrationNow);
  }

  if (!nextMeta.estimatedBaselineCapturedAt) {
    if (nextMeta.snapshot1TakenAt) {
      nextMeta = { ...nextMeta, estimatedBaselineCapturedAt: nextMeta.snapshot1TakenAt };
    } else {
      nextMeta = ensureEstimatedBaseline(nextMeta, result, migrationNow);
    }
  }

  if (!nextMeta.uatTrackingEnabled && nextMeta.snapshot1TakenAt != null) {
    nextMeta = { ...nextMeta, uatTrackingEnabled: true };
  }

  if (nextMeta.uatTrackingEnabled && !config.replanAsOf) {
    nextConfig = normalizeConfig({ ...config, replanAsOf: migrationNow });
    nextMeta = { ...nextMeta, replanAsOf: migrationNow };
  }

  return { plannerMeta: nextMeta, config: nextConfig };
};

export const applyFrozenCurSchedule = (
  tasks: Task[],
  resources: Resource[],
  built: ReturnType<typeof derive> & { config: Config },
  plannerMeta: PlannerMeta,
): Pick<PlannerState, "result" | "remainingUtilization"> => {
  if (!plannerMeta.uatTrackingEnabled || !plannerMeta.curScheduleSnapshot) {
    return { result: built.result, remainingUtilization: built.remainingUtilization };
  }
  const frozen = deserializeScheduleResult(plannerMeta.curScheduleSnapshot);
  const activeIds = new Set(activeSprintTasks(tasks).map((task) => task.id));
  const result = mergeFrozenScheduleWithFresh(frozen, built.result, activeIds, built.config);
  return {
    result,
    remainingUtilization: computeUtilization(resources, result, built.config),
  };
};

export const finalizePlannerBuild = (
  built: ReturnType<typeof buildState>,
  plannerMeta: PlannerMeta,
  options?: BuildPlannerOptions,
) => {
  const { removedDuplicateTaskIds, ...builtState } = built;
  const migrated = runPlannerMetaMigration(
    pruneRemovedTaskIdsFromPlannerMeta(mergePlannerMetaPatch(plannerMeta), removedDuplicateTaskIds),
    builtState.result,
    builtState.config,
  );
  // Seed Cur freeze when tracking is on but snapshot was never captured (e.g. baseline-only meta).
  let nextMeta = seedCurScheduleFreeze(migrated.plannerMeta, builtState.result);
  const shouldRescheduleCur = options?.rescheduleCur ?? !nextMeta.uatTrackingEnabled;
  let result = builtState.result;
  let remainingUtilization = builtState.remainingUtilization;

  if (shouldRescheduleCur) {
    const takenAt = new Date().toISOString();
    if (options?.markProgressTaskIds && options.previousSchedule) {
      result = mergeMarkProgressSchedule(options.previousSchedule, result, options.markProgressTaskIds);
      remainingUtilization = computeUtilization(builtState.resources, result, builtState.config);
    }
    if (nextMeta.uatTrackingEnabled) {
      nextMeta = captureCurScheduleMeta(nextMeta, result, takenAt);
    }
  } else {
    const frozen = applyFrozenCurSchedule(builtState.tasks, builtState.resources, builtState, nextMeta);
    result = frozen.result;
    remainingUtilization = frozen.remainingUtilization;
  }

  return {
    ...builtState,
    config: migrated.config,
    result,
    remainingUtilization,
    plannerMeta: ensureEstimatedBaseline(nextMeta, result, new Date().toISOString()),
  };
};

/** The store's build step with its planner meta: schedule the board, then apply the meta rules. */
export type BuildWithPlannerMeta = (
  tasks: Task[],
  resources: Resource[],
  config: Config,
  plannerMeta: PlannerMeta,
  options?: BuildPlannerOptions,
) => ReturnType<typeof finalizePlannerBuild>;
