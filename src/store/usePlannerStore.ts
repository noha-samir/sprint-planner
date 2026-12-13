"use client";

/**
 * Main planner store (Zustand): board tasks, people, sprint settings and the computed schedule.
 * Saved to localStorage in the browser.
 */
import { nextKnownBoardVersion, type BoardVersionChanges } from "@/lib/planner/boardVersionRule";
import { create } from "zustand";
import {
  SPRINT_SETTINGS_DEFAULTS,
  withSharedSprintSettings,
  type SharedSprintSettings,
} from "@/lib/scheduler/sharedSprintSettings";
import { withFullSprintCapacity } from "@/lib/planner/sprintCapacity";
import { createJSONStorage, persist } from "zustand/middleware";
import { createThrottledStorage } from "./throttledStorage";
import { parseCalendarDate, todayDateKey, totalWorkingHoursForSprint } from "@/lib/scheduler/calendar";
import { schedule } from "@/lib/scheduler/engine";
import {
  computeSprintUtilizationFromTasks,
  computeUtilization,
  type ResourceUtilization,
  type SprintTaskUtilization,
} from "@/lib/scheduler/utilization";
import { appendTaskIdsToDashboardOrder, buildDashboardTaskOrder } from "@/lib/planner/dashboardTaskOrder";
import {
  defaultPlannerMeta,
  mergePlannerMetaPatch,
  PLANNER_META_RULES_VERSION,
  type PlannerMeta,
} from "@/lib/planner/plannerMeta";
import {
  applyPlannerMetaForTaskPatch,
  clearTaskIdsFromNeedRemark,
  filterTaskPatchToActualChanges,
  markTaskIdsNeedRemark,
  removeTaskIdFromNeedRemark,
  TASK_PATCH_KEYS_IGNORED_FOR_REMARK,
} from "@/lib/planner/pendingMarkProgress";
import { markProgressTaskIds, mergeMarkProgressSchedule, type MarkProgressScope } from "@/lib/planner/markProgressScope";
import { markSubtasksDone, normalizeJiraSyncedFields } from "@/lib/tracker/shared";
import {
  deserializeScheduleResult,
  mergeFrozenScheduleWithFresh,
  serializeScheduleResult,
} from "@/lib/planner/scheduleSnapshot";
import { startSprintOnServer } from "@/lib/history/client";
import type { BulkPasteRow } from "@/lib/planner/bulkTaskPaste";
import { coerceAssigneeNamesToRoster, coerceAssigneesForRole } from "@/lib/planner/resourceIdentity";
import { isTechnicalTaskIssueType } from "@/lib/planner/taskIssueFilters";
import {
  collapseTasksByStoryLink,
  filterDraftsSkippingExistingStoryLinks,
} from "@/lib/planner/storyLinkIdentity";
import {
  activeSprintTasks,
  buildCarryOverTasks,
  compactPrioritiesAfterRelease,
  enforceUniquePoPriorities,
  type CarryOverRemainingByTaskId,
} from "./taskRules";
import { normalizeMobileAppFlag } from "@/lib/scheduler/mobilePlatform";
import {
  type Config,
  type Resource,
  type ScheduleResult,
  type Task,
  type TaskWorkflowStatus,
} from "@/lib/scheduler/types";
import {
  DEFAULT_JIRA_STORY_STATUSES,
  DEFAULT_TASK_STATUS,
  isReleasedTaskStatus,
  normalizeTaskStatus,
} from "@/lib/scheduler/taskStatus";
import {
  mergeIncomingTasksWithCurrent,
  normalizeReplanStep,
  shouldSkipIncomingPlannerSnapshot,
} from "./replanMerge";

export { activeSprintTasks } from "./taskRules";

export type ServerPlannerSnapshot = {
  tasks: Task[];
  resources: Resource[];
  config: Config;
  plannerMeta?: PlannerMeta;
  timelineStartDate?: string | null;
  serverUpdatedAt?: string | null;
};

interface PlannerState {
  hasHydrated: boolean;
  activeSquadId: string | null;
  /** Squad the tasks and people on screen were loaded for. Null until a load lands. */
  boardSquadId: string | null;
  timelineStartDate: string | null;
  /** ISO time of last local edit; used to avoid server hydrate overwriting unsynced pulls. */
  lastLocalMutationAt: string | null;
  /** Last known server updatedAt for optimistic concurrency on save. */
  lastServerUpdatedAt: string | null;
  /**
   * Bumped on Start New Sprint so the dashboard can reset filters
   * (carry-overs become current-sprint rows).
   */
  sprintBoardGeneration: number;
  tasks: Task[];
  resources: Resource[];
  config: Config;
  plannerMeta: PlannerMeta;
  result: ScheduleResult;
  remainingUtilization: ResourceUtilization[];
  sprintUtilization: SprintTaskUtilization;
  addTask: (draft?: {
    issueType?: string;
    jiraSprintId?: number | null;
    jiraSprintName?: string | null;
    jiraSprintState?: "active" | "none" | null;
  }) => string;
  addTasks: (drafts: BulkPasteRow[]) => string[];
  updateTask: (id: string, patch: Partial<Task>) => void;
  /** Apply the same patch to many tasks in one reschedule / save. */
  updateTasks: (ids: string[], patch: Partial<Task>) => void;
  /**
   * Apply a different patch per task in one reschedule / save (e.g. all Jira pull/push results at once).
   * Same rules as updateTask (priority uniqueness, release compaction, Need remark).
   */
  applyTaskPatches: (patches: Array<{ id: string; patch: Partial<Task> }>) => void;
  removeTask: (id: string) => void;
  addResource: (type: Resource["type"]) => void;
  /** Append a Jira-validated roster person (exact display name). */
  addMappedResource: (resource: Resource) => void;
  /**
   * Add capacity rows the server already saved (people of this squad the board did not list yet).
   * Not a local edit: no unsaved flag and no remark flags.
   */
  mergeServerResources: (incoming: Resource[]) => void;
  updateResource: (index: number, resource: Resource) => void;
  removeResource: (index: number) => void;
  /** Rename resources to Jira display names and clear nicknames (after assignee sync). */
  applyJiraResourceRenames: (renames: Array<{ from: string; to: string }>) => void;
  clearResourceNicknames: () => void;
  /** Apply home-squad days off to the plan without marking the board unsaved. */
  applyPeopleSchedule: (patch: {
    personOffDays: Record<string, string[]>;
    personLentHours: Record<string, number>;
    borrowedPeople: string[];
  }) => void;
  updateConfig: (patch: Partial<Config>) => void;
  startNewSprint: (options?: {
    sprintStartDate?: string;
    /** When set, custom sprint end; when null/omitted with normal=true, clear custom end. */
    sprintEndDate?: string | null;
    normalSprint?: boolean;
    carryRemainingByTaskId?: CarryOverRemainingByTaskId;
    /** Shared hours, workday start, normal length and holidays the new sprint takes. */
    sharedSettings?: SharedSprintSettings;
  }) => Promise<void>;
  /** Replace the live board with an archived History snapshot (tasks / resources / config). */
  restoreSprintFromHistory: (snapshot: {
    tasks: Task[];
    resources: Resource[];
    config: Config;
    /** Shared hours, workday start, normal length and holidays the restored sprint runs on. */
    sharedSettings?: SharedSprintSettings;
  }) => void;
  hydrateFromServer: (data: ServerPlannerSnapshot, options?: { force?: boolean; squadId?: string }) => void;
  /** Open one squad's saved board and select that squad in the same update. */
  openSquadBoard: (squadId: string, data: ServerPlannerSnapshot | null) => void;
  /**
   * After a save conflict: take the saved planner and re-apply only our local versions of `keepLocalTaskIds`
   * (e.g. stories a Jira pull/push just changed). Stays dirty so the next save writes the merge.
   */
  rebaseOntoServerSnapshot: (data: ServerPlannerSnapshot, keepLocalTaskIds: string[]) => void;
  /** Drop unsaved local edits and load the saved planner as-is. */
  replaceWithServerSnapshot: (data: ServerPlannerSnapshot) => void;
  markProgressNow: (scope: MarkProgressScope) => void;
  /**
   * Record a successful save. Clears `lastLocalMutationAt` only when it still equals `savedMutationAt`
   * (the stamp captured when the save started); omit it to clear unconditionally.
   */
  markPlannerSyncedToServer: (serverUpdatedAt?: string | null, savedMutationAt?: string | null) => void;
  /**
   * Keep the new board version after this tab changed people on the server (borrow, add person).
   * Only moves forward when the tab had already seen the previous version, so other saves still 409.
   */
  adoptBoardVersions: (changes: BoardVersionChanges | null | undefined) => void;
  setHasHydrated: (value: boolean) => void;
  setActiveSquadId: (squadId: string | null) => void;
  setBoardSquadId: (squadId: string | null) => void;
  setTimelineStartDate: (timelineStartDate: string | null) => void;
  hydrateEmptySquad: () => void;
}

const createDefaultConfig = (): Config => {
  const today = todayDateKey();
  return {
    sprintStartDate: today,
    planningSunday: today,
    extraHolidays: [],
    hoursPerDay: SPRINT_SETTINGS_DEFAULTS.hoursPerDay,
    sprintWorkingDays: SPRINT_SETTINGS_DEFAULTS.sprintWorkingDays,
    sprintEndDate: null,
    theme: "ocean",
    releaseStrategy: SPRINT_SETTINGS_DEFAULTS.defaultReleaseStrategy,
    workdayStartHour: SPRINT_SETTINGS_DEFAULTS.workdayStartHour,
    replanAsOf: null,
  };
};

const emptyTask = (): Task => ({
  id: crypto.randomUUID(),
  storyName: "",
  storyLink: "",
  tags: [],
  taskNotes: "",
  poPriority: null,
  feDevs: [],
  feHours: 0,
  beDevs: [],
  beHours: 0,
  androidDevs: [],
  androidHours: 0,
  iosDevs: [],
  iosHours: 0,
  needsIos: false,
  mobileApp: "none",
  moStartDate: null,
  integrationHours: 0,
  integrationFlags: {
    needsDevOps: false,
    needsCdc: false,
    needsDbSync: false,
    needsOtherSquad: false,
    needsThirdParty: false,
  },
  qcs: [],
  qcHours: 0,
  productManagers: [],
  bufferHours: 0,
  replanFromStep: null,
  carryToNextSprint: false,
  carriedFromPreviousSprint: false,
  remainingFeHours: null,
  remainingBeHours: null,
  remainingAndroidHours: null,
  remainingIosHours: null,
  remainingQcHours: null,
  remainingIntegrationHours: null,
  remainingBufferHours: null,
  releaseGroup: null,
  status: DEFAULT_TASK_STATUS,
});

type LegacyTaskFields = {
  moDevs?: string[];
  moHours?: number;
  jira?: {
    subtasks?: Array<{ role?: string }>;
  };
};

const normalizeJiraSubtaskRole = (role: unknown): "fe" | "be" | "android" | "ios" => {
  if (role === "be") return "be";
  if (role === "ios") return "ios";
  if (role === "android" || role === "mo") return "android";
  return "fe";
};

/** Fields that do not change schedule math — skip full reschedule on patch. */
const COSMETIC_TASK_PATCH_KEYS = new Set<keyof Task>(TASK_PATCH_KEYS_IGNORED_FOR_REMARK);
const patchRequiresReschedule = (patch: Partial<Task>): boolean =>
  Object.keys(patch).some((key) => !COSMETIC_TASK_PATCH_KEYS.has(key as keyof Task));

const derive = (tasks: Task[], resources: Resource[], config: Config) => {
  const result = schedule(activeSprintTasks(tasks), resources, config);
  const remainingUtilization = computeUtilization(resources, result, config);
  const sprintUtilization = computeSprintUtilizationFromTasks(tasks, resources, config);
  return { result, remainingUtilization, sprintUtilization };
};

type BuildPlannerOptions = {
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

const captureCurScheduleMeta = (meta: PlannerMeta, result: ScheduleResult, takenAt: string): PlannerMeta => ({
  ...meta,
  curScheduleSnapshot: serializeScheduleResult(result),
  curScheduleTakenAt: takenAt,
});

const hasReleaseDates = (result: ScheduleResult) => result.tasks.some((task) => task.releaseDate != null);

/**
 * When estimated baseline exists, UAT tracking turns on — but Mark Progress freeze
 * only works with a Cur snapshot. Seed it from the current schedule so later edits
 * light Mark Progress instead of live-recalculating.
 */
const seedCurScheduleFreeze = (meta: PlannerMeta, result: ScheduleResult): PlannerMeta => {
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

const normalizeOptionalHours = (value: number | null | undefined): number | null =>
  value != null && Number.isFinite(value) ? Math.max(0, value) : null;

const normalizeTask = (task: Task): Task => {
  const legacy = task as Task & LegacyTaskFields;
  const androidDevs = Array.isArray(task.androidDevs)
    ? task.androidDevs
    : Array.isArray(legacy.moDevs)
      ? legacy.moDevs
      : [];
  const androidHours = Number.isFinite(task.androidHours)
    ? Math.max(0, task.androidHours)
    : Number.isFinite(legacy.moHours)
      ? Math.max(0, legacy.moHours as number)
      : 0;
  const needsIos = Boolean(task.needsIos);
  const iosDevs = Array.isArray(task.iosDevs) ? task.iosDevs : [];
  const iosHours = Number.isFinite(task.iosHours) ? Math.max(0, task.iosHours) : 0;

  return {
    ...task,
    storyName: task.storyName ?? "",
    storyLink: task.storyLink ?? "",
    tags: Array.isArray(task.tags) ? task.tags : [],
    taskNotes: task.taskNotes ?? "",
    poPriority:
      task.poPriority === null || task.poPriority === undefined
        ? null
        : Math.max(1, Math.trunc(task.poPriority) || 1),
    feDevs: Array.isArray(task.feDevs) ? task.feDevs : [],
    feHours: Number.isFinite(task.feHours) ? Math.max(0, task.feHours) : 0,
    beDevs: Array.isArray(task.beDevs) ? task.beDevs : [],
    beHours: Number.isFinite(task.beHours) ? Math.max(0, task.beHours) : 0,
    androidDevs,
    androidHours,
    iosDevs: needsIos ? iosDevs : [],
    iosHours: needsIos ? iosHours : 0,
    needsIos,
    mobileApp: normalizeMobileAppFlag(task.mobileApp),
    moStartDate: (() => {
      const raw = typeof task.moStartDate === "string" ? task.moStartDate.trim() : "";
      return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
    })(),
    integrationHours: Number.isFinite(task.integrationHours) ? Math.max(0, task.integrationHours) : 0,
    integrationFlags: {
      needsDevOps: task.integrationFlags?.needsDevOps ?? false,
      needsCdc: task.integrationFlags?.needsCdc ?? false,
      needsDbSync: task.integrationFlags?.needsDbSync ?? false,
      needsOtherSquad: task.integrationFlags?.needsOtherSquad ?? false,
      needsThirdParty: task.integrationFlags?.needsThirdParty ?? false,
    },
    qcs: Array.isArray(task.qcs) ? task.qcs : [],
    qcHours: Number.isFinite(task.qcHours) ? Math.max(0, task.qcHours) : 0,
    productManagers: Array.isArray(task.productManagers) ? task.productManagers : [],
    bufferHours: Number.isFinite(task.bufferHours) ? Math.max(0, task.bufferHours ?? 0) : 0,
    replanFromStep: normalizeReplanStep(task.replanFromStep),
    status: normalizeTaskStatus(task.status),
    carryToNextSprint: task.carryToNextSprint ?? false,
    carriedFromPreviousSprint: task.carriedFromPreviousSprint ?? false,
    remainingFeHours: normalizeOptionalHours(task.remainingFeHours),
    remainingBeHours: normalizeOptionalHours(task.remainingBeHours),
    remainingAndroidHours: normalizeOptionalHours(task.remainingAndroidHours),
    remainingIosHours: normalizeOptionalHours(task.remainingIosHours),
    remainingQcHours: normalizeOptionalHours(task.remainingQcHours),
    remainingIntegrationHours: normalizeOptionalHours(task.remainingIntegrationHours),
    remainingBufferHours: normalizeOptionalHours(task.remainingBufferHours),
    releaseGroup:
      typeof task.releaseGroup === "string" && task.releaseGroup.trim() ? task.releaseGroup.trim() : null,
    jiraSprintId:
      typeof task.jiraSprintId === "number" && Number.isFinite(task.jiraSprintId) ? task.jiraSprintId : null,
    jiraSprintName:
      typeof task.jiraSprintName === "string" && task.jiraSprintName.trim() ? task.jiraSprintName.trim() : null,
    jiraSprintState:
      task.jiraSprintState === "active" ||
      task.jiraSprintState === "future" ||
      task.jiraSprintState === "closed" ||
      task.jiraSprintState === "none"
        ? task.jiraSprintState
        : null,
    jira: task.jira
      ? {
          parentIssueKey: task.jira.parentIssueKey ?? "",
          lastPushedAt: task.jira.lastPushedAt ?? null,
          lastPulledAt: task.jira.lastPulledAt ?? null,
          subtasks: Array.isArray(task.jira.subtasks)
            ? task.jira.subtasks.map((subtask) => ({
                key: subtask.key ?? "",
                role: normalizeJiraSubtaskRole(subtask.role),
                assigneeName: subtask.assigneeName ?? "",
                hours: Number.isFinite(subtask.hours) ? subtask.hours : 0,
                ...(typeof subtask.status === "string" && subtask.status.trim()
                  ? { status: subtask.status.trim() }
                  : {}),
              }))
            : [],
          ...(task.jira.syncedFields ? { syncedFields: normalizeJiraSyncedFields(task.jira.syncedFields) } : {}),
        }
      : undefined,
  };
};

/** Clamp each person's hours to 0…the sprint's real total (hours per day × working days). */
const normalizeResourceCapacities = (resources: Resource[], config: Config): Resource[] => {
  const maxHours = totalWorkingHoursForSprint(config);
  return resources.map((resource) => {
    const normalizedLegacyCapacity =
      resource.capacityHours === undefined
        ? undefined
        : Math.max(0, Math.min(maxHours, resource.capacityHours));
    const ownershipMode = resource.ownershipMode ?? "shared";
    const ourSquadHours =
      resource.ourSquadHours === undefined
        ? normalizedLegacyCapacity
        : Math.max(0, Math.min(maxHours, resource.ourSquadHours));
    return {
      ...resource,
      nickname: undefined,
      ownershipMode,
      ourSquadHours,
      capacityHours: normalizedLegacyCapacity,
    };
  });
};

const normalizeConfig = (config: Config): Config => ({
  ...config,
  workdayStartHour: config.workdayStartHour ?? SPRINT_SETTINGS_DEFAULTS.workdayStartHour,
  replanAsOf: config.replanAsOf ?? null,
});

const pruneRemovedTaskIdsFromPlannerMeta = (meta: PlannerMeta, removedIds: string[]): PlannerMeta => {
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

/**
 * Apply the planner's role rules to the Jira baseline (the values "Needs push" compares against), so a person the
 * planner never keeps in a role — e.g. an Other squad dev on a Jira [BE] subtask — is not an unpushed change.
 * @param jira - Normalized Jira meta of a task.
 * @param resources - Squad roster.
 * @param technical - Technical Task: FE/BE people are never kept.
 * @returns Jira meta with baseline names coerced like the role columns; unchanged when there is no baseline.
 */
const coerceJiraBaselineToRoster = (
  jira: Task["jira"],
  resources: Resource[],
  technical: boolean,
): Task["jira"] => {
  const synced = jira?.syncedFields;
  if (!jira || !synced || resources.length === 0) return jira;
  const coerced = normalizeJiraSyncedFields({
    ...synced,
    feDevs: technical ? [] : coerceAssigneesForRole(synced.feDevs, resources, ["FE"]),
    beDevs: technical ? [] : coerceAssigneesForRole(synced.beDevs, resources, ["BE"]),
    androidDevs: coerceAssigneesForRole(synced.androidDevs, resources, ["MO"]),
    iosDevs: coerceAssigneesForRole(synced.iosDevs, resources, ["MO"]),
    qcEngineer: coerceAssigneesForRole([synced.qcEngineer], resources, ["QC"])[0] ?? "",
  });
  return coerced ? { ...jira, syncedFields: coerced } : jira;
};

const buildState = (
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

const buildBaselineReleaseMap = (result: ScheduleResult): Record<string, string> => {
  const map: Record<string, string> = {};
  result.tasks.forEach((task) => {
    if (task.releaseDate) {
      map[task.id] = task.releaseDate.toISOString();
    }
  });
  return map;
};

const ensureEstimatedBaseline = (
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

const runPlannerMetaMigration = (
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

const applyFrozenCurSchedule = (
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

const finalizePlannerBuild = (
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

type PersistedSlice = Pick<
  PlannerState,
  | "tasks"
  | "resources"
  | "config"
  | "plannerMeta"
  | "timelineStartDate"
  | "activeSquadId"
  | "boardSquadId"
  | "lastLocalMutationAt"
  | "lastServerUpdatedAt"
>;

const mergePersistedWithDerived = (persistedState: unknown, currentState: PlannerState): PlannerState => {
  if (persistedState == null || typeof persistedState !== "object") {
    return currentState;
  }
  const merged = { ...currentState, ...(persistedState as PersistedSlice) };
  const { tasks, resources, config, plannerMeta } = merged;
  if (!Array.isArray(tasks) || !Array.isArray(resources) || config == null) {
    return merged;
  }
  const meta = mergePlannerMetaPatch(plannerMeta);
  const cfg = normalizeConfig(config);
  const normalizedResources = normalizeResourceCapacities(resources, cfg);
  const normalizedTasks = tasks.map((task) => normalizeTask(task));
  const built = buildState(normalizedTasks, normalizedResources, cfg);
  const finalized = finalizePlannerBuild(built, meta);
  return {
    ...merged,
    ...finalized,
    ...(built.removedDuplicateTaskIds.length > 0 ? touchMutation() : {}),
  };
};

const touchMutation = (): { lastLocalMutationAt: string } => ({
  lastLocalMutationAt: new Date().toISOString(),
});

export const taskStatuses: TaskWorkflowStatus[] = [...DEFAULT_JIRA_STORY_STATUSES];
/** Throttled localStorage for the persisted board (see throttledStorage.ts). */
const plannerStorage = createThrottledStorage(() => localStorage, 500);

export const usePlannerStore = create<PlannerState>()(
  persist(
    (set, get) => {
      const buildWithPlannerMeta = (
        tasks: Task[],
        resources: Resource[],
        config: Config,
        plannerMeta: PlannerMeta,
        options?: BuildPlannerOptions,
      ) =>
        finalizePlannerBuild(
          buildState(tasks, resources, config, {
            preserveDuplicateStoryLinks: options?.preserveDuplicateStoryLinks,
          }),
          plannerMeta,
          options,
        );
      return ({
      hasHydrated: false,
      activeSquadId: null,
      boardSquadId: null,
      timelineStartDate: null,
      lastLocalMutationAt: null,
      lastServerUpdatedAt: null,
      sprintBoardGeneration: 0,
      ...buildState([], [], createDefaultConfig()),
      plannerMeta: defaultPlannerMeta(),
      setHasHydrated: (value) => set({ hasHydrated: value }),
      setActiveSquadId: (activeSquadId) => set({ activeSquadId }),
      setBoardSquadId: (boardSquadId) => set({ boardSquadId }),
      setTimelineStartDate: (timelineStartDate) => set({ timelineStartDate }),
      markPlannerSyncedToServer: (serverUpdatedAt, savedMutationAt) =>
        set((state) => ({
          lastLocalMutationAt:
            savedMutationAt === undefined || state.lastLocalMutationAt === savedMutationAt
              ? null
              : state.lastLocalMutationAt,
          ...(serverUpdatedAt !== undefined
            ? { lastServerUpdatedAt: serverUpdatedAt?.trim() || null }
            : {}),
        })),
      adoptBoardVersions: (changes) =>
        set((state) => {
          const squadId = state.boardSquadId ?? state.activeSquadId;
          if (!changes || !squadId) return {};
          const next = nextKnownBoardVersion(state.lastServerUpdatedAt, changes[squadId]);
          return next === state.lastServerUpdatedAt ? {} : { lastServerUpdatedAt: next };
        }),
      hydrateEmptySquad: () => {
        const today = todayDateKey();
        set({
          ...buildWithPlannerMeta(
            [],
            [],
            normalizeConfig({
              ...createDefaultConfig(),
              sprintStartDate: today,
              planningSunday: today,
            }),
            defaultPlannerMeta(),
          ),
          plannerMeta: defaultPlannerMeta(),
          timelineStartDate: null,
          ...touchMutation(),
        });
      },
      addTask: (draft) => {
        const { tasks, resources, config, plannerMeta } = get();
        const newTask = normalizeTask({
          ...emptyTask(),
          ...(draft?.issueType ? { issueType: draft.issueType } : {}),
          jiraSprintId: draft?.jiraSprintId ?? null,
          jiraSprintName: draft?.jiraSprintName ?? null,
          jiraSprintState: draft?.jiraSprintState ?? "none",
        });
        // Empty To Do rows do not need Mark Progress; hours/assignee edits will flag later.
        set({
          ...buildWithPlannerMeta([...tasks, newTask], resources, config, plannerMeta),
          ...touchMutation(),
        });
        return newTask.id;
      },
      addTasks: (drafts) => {
        const { tasks, resources, config, plannerMeta, result: currentResult } = get();
        const validDrafts = filterDraftsSkippingExistingStoryLinks(
          drafts.filter((draft) => draft.isValid),
          tasks,
        );
        if (validDrafts.length === 0) {
          return [];
        }

        const newTasks = validDrafts.map((draft: BulkPasteRow) =>
          normalizeTask({
            ...emptyTask(),
            storyName: draft.storyName,
            storyLink: draft.storyLink,
            beDevs: draft.beDevs,
            feDevs: draft.feDevs,
            androidDevs: draft.androidDevs,
            iosDevs: draft.iosDevs,
            qcs: draft.qcs,
            productManagers: draft.productManagers ?? [],
            beHours: draft.beHours ?? 0,
            feHours: draft.feHours ?? 0,
            androidHours: draft.androidHours ?? 0,
            iosHours: draft.iosHours ?? 0,
            needsIos: draft.needsIos ?? false,
            mobileApp: draft.mobileApp ?? "none",
            moStartDate: draft.moStartDate ?? null,
            qcHours: draft.qcHours ?? 0,
            tags: Array.isArray(draft.tags) ? [...new Set(draft.tags.map((tag) => tag.trim()).filter(Boolean))] : [],
            issueType: draft.issueType,
            isEmStory: draft.isEmStory ?? false,
            isPmStory: draft.isPmStory ?? false,
          }),
        );

        const combinedTasks = [...tasks, ...newTasks];
        const newTaskIds = newTasks.map((task) => task.id);
        const activeIds = activeSprintTasks(combinedTasks).map((task) => task.id);

        let nextMeta = seedCurScheduleFreeze(plannerMeta, currentResult);
        if (nextMeta.uatTrackingEnabled) {
          nextMeta = {
            ...nextMeta,
            dashboardTaskOrder: appendTaskIdsToDashboardOrder(
              nextMeta.dashboardTaskOrder,
              activeIds,
              newTaskIds,
            ),
          };
        }
        nextMeta = markTaskIdsNeedRemark(nextMeta, newTaskIds);

        set({
          ...buildWithPlannerMeta(combinedTasks, resources, config, nextMeta),
          ...touchMutation(),
        });
        return newTaskIds;
      },
      updateTask: (id, patch) => {
        get().applyTaskPatches([{ id, patch }]);
      },
      applyTaskPatches: (patches) => {
        const { tasks, resources, config, plannerMeta, result: currentResult } = get();
        const previousById = new Map(tasks.map((task) => [task.id, task]));
        const changes: Array<{ id: string; patch: Partial<Task>; previous: Task }> = [];
        for (const { id, patch } of patches) {
          const previous = previousById.get(id);
          if (!previous) continue;
          const effectivePatch = filterTaskPatchToActualChanges(previous, patch);
          if (Object.keys(effectivePatch).length > 0) {
            changes.push({ id, patch: effectivePatch, previous });
          }
        }
        if (changes.length === 0) {
          return;
        }

        const patchById = new Map(changes.map((change) => [change.id, change.patch]));
        const patched = tasks.map((task) => {
          const patch = patchById.get(task.id);
          if (!patch) return task;
          const normalized = normalizeTask({ ...task, ...patch });
          // Jira-only patches skip buildState, so the baseline gets the roster rules here.
          return patch.jira
            ? {
                ...normalized,
                jira: coerceJiraBaselineToRoster(
                  normalized.jira,
                  resources,
                  isTechnicalTaskIssueType(normalized.issueType),
                ),
              }
            : normalized;
        });
        const requiresReschedule = changes.some((change) => patchRequiresReschedule(change.patch));

        if (!requiresReschedule) {
          set({
            tasks: patched,
            plannerMeta: changes.reduce(
              (meta, change) => applyPlannerMetaForTaskPatch(meta, change.id, change.patch, change.previous),
              plannerMeta,
            ),
            ...touchMutation(),
          });
          return;
        }

        // Freeze the pre-edit schedule first so Mark Progress lights and Cur does not jump.
        let nextMeta = seedCurScheduleFreeze(plannerMeta, currentResult);
        const patchedStatusById = new Map(patched.map((task) => [task.id, task.status]));
        let updated = patched;
        let releasedOrder = false;
        const closeSubtasks = new Set<string>();
        for (const change of changes) {
          if (Object.prototype.hasOwnProperty.call(change.patch, "poPriority") && change.patch.poPriority !== undefined) {
            updated = enforceUniquePoPriorities(updated, change.id, change.patch.poPriority ?? null);
          }
          const becameReleased =
            !isReleasedTaskStatus(change.previous.status) &&
            isReleasedTaskStatus(patchedStatusById.get(change.id) ?? "");
          if (becameReleased) {
            releasedOrder = true;
            if (!Object.prototype.hasOwnProperty.call(change.patch, "jira")) closeSubtasks.add(change.id);
          }
          nextMeta = applyPlannerMetaForTaskPatch(nextMeta, change.id, change.patch, change.previous);
        }
        if (releasedOrder) {
          updated = compactPrioritiesAfterRelease(updated);
        }
        if (closeSubtasks.size > 0) {
          updated = updated.map((task) => (closeSubtasks.has(task.id) ? markSubtasksDone(task) : task));
        }
        set({
          ...buildWithPlannerMeta(updated, resources, config, nextMeta),
          ...touchMutation(),
        });
      },
      updateTasks: (ids, patch) => {
        const idSet = new Set(ids);
        if (idSet.size === 0 || Object.keys(patch).length === 0) {
          return;
        }

        const { tasks, resources, config, plannerMeta, result: currentResult } = get();
        const previousById = new Map(tasks.map((task) => [task.id, task]));
        const changedIds: string[] = [];
        const updated = tasks.map((task) => {
          if (!idSet.has(task.id)) {
            return task;
          }
          const effectivePatch = filterTaskPatchToActualChanges(task, patch);
          if (Object.keys(effectivePatch).length === 0) {
            return task;
          }
          changedIds.push(task.id);
          return normalizeTask({ ...task, ...effectivePatch });
        });
        if (changedIds.length === 0) {
          return;
        }

        let nextMeta = plannerMeta;
        if (patchRequiresReschedule(patch)) {
          nextMeta = seedCurScheduleFreeze(plannerMeta, currentResult);
        }
        let nextTasks = updated;
        const nextById = new Map(nextTasks.map((task) => [task.id, task]));
        const releasedOrder = changedIds.some((id) => {
          const previous = previousById.get(id);
          const next = nextById.get(id);
          return Boolean(
            previous &&
              next &&
              !isReleasedTaskStatus(previous.status) &&
              isReleasedTaskStatus(next.status),
          );
        });
        if (releasedOrder) {
          nextTasks = compactPrioritiesAfterRelease(nextTasks);
          const closeSubtasks = new Set(
            changedIds.filter((id) => {
              const previous = previousById.get(id);
              const next = nextById.get(id);
              return Boolean(
                previous && next && !isReleasedTaskStatus(previous.status) && isReleasedTaskStatus(next.status),
              );
            }),
          );
          nextTasks = nextTasks.map((task) => (closeSubtasks.has(task.id) ? markSubtasksDone(task) : task));
        }
        for (const id of changedIds) {
          nextMeta = applyPlannerMetaForTaskPatch(nextMeta, id, patch, previousById.get(id));
        }

        if (!patchRequiresReschedule(patch)) {
          set({
            tasks: nextTasks,
            plannerMeta: nextMeta,
            ...touchMutation(),
          });
          return;
        }

        set({
          ...buildWithPlannerMeta(nextTasks, resources, config, nextMeta),
          ...touchMutation(),
        });
      },
      removeTask: (id) => {
        const { tasks, resources, config, plannerMeta } = get();
        set({
          ...buildWithPlannerMeta(
            tasks.filter((task) => task.id !== id),
            resources,
            config,
            removeTaskIdFromNeedRemark(plannerMeta, id),
          ),
          ...touchMutation(),
        });
      },
      addResource: (type) => {
        const { tasks, resources, config, plannerMeta } = get();
        const totalHours = totalWorkingHoursForSprint(config);
        set({
          ...buildWithPlannerMeta(
            tasks,
            [
              ...resources,
              {
                type,
                name: `${type}-${resources.length + 1}`,
                ownershipMode: "shared",
                ourSquadHours: totalHours,
                capacityHours: totalHours,
              },
            ],
            config,
            markTaskIdsNeedRemark(
              plannerMeta,
              activeSprintTasks(tasks).map((task) => task.id),
            ),
          ),
          ...touchMutation(),
        });
      },
      addMappedResource: (resource) => {
        const { tasks, resources, config, plannerMeta } = get();
        const name = resource.name.trim();
        if (!name) return;
        if (resources.some((row) => row.name.trim().toLowerCase() === name.toLowerCase())) {
          return;
        }
        set({
          ...buildWithPlannerMeta(
            tasks,
            [...resources, { ...resource, name, nickname: undefined }],
            config,
            markTaskIdsNeedRemark(
              plannerMeta,
              activeSprintTasks(tasks).map((task) => task.id),
            ),
          ),
          ...touchMutation(),
        });
      },
      mergeServerResources: (incoming) => {
        const { tasks, resources, config, plannerMeta } = get();
        const haveAccounts = new Set(
          resources.map((row) => row.jiraAccountId?.trim()).filter((id): id is string => Boolean(id)),
        );
        const haveNames = new Set(resources.map((row) => row.name.trim().toLowerCase()));
        const added: Resource[] = [];
        for (const row of incoming) {
          const name = row.name.trim();
          const account = row.jiraAccountId?.trim();
          if (!name || haveNames.has(name.toLowerCase()) || (account && haveAccounts.has(account))) continue;
          haveNames.add(name.toLowerCase());
          if (account) haveAccounts.add(account);
          added.push({ ...row, name });
        }
        if (added.length === 0) return;
        set(buildWithPlannerMeta(tasks, [...resources, ...added], config, plannerMeta));
      },
      updateResource: (index, resource) => {
        const { tasks, resources, config, plannerMeta } = get();
        const previous = resources[index];
        const updated = resources.map((item, idx) => (idx === index ? resource : item));
        const updatedTasks =
          previous && previous.name !== resource.name
            ? tasks.map((task) => ({
                ...task,
                feDevs: task.feDevs.map((name) => (name === previous.name ? resource.name : name)),
                beDevs: task.beDevs.map((name) => (name === previous.name ? resource.name : name)),
                androidDevs: task.androidDevs.map((name) =>
                  name === previous.name ? resource.name : name,
                ),
                iosDevs: task.iosDevs.map((name) => (name === previous.name ? resource.name : name)),
                qcs: task.qcs.map((name) => (name === previous.name ? resource.name : name)),
                productManagers: (task.productManagers ?? []).map((name) =>
                  name === previous.name ? resource.name : name,
                ),
              }))
            : tasks;
        set({
          ...buildWithPlannerMeta(
            updatedTasks,
            updated,
            config,
            markTaskIdsNeedRemark(
              plannerMeta,
              activeSprintTasks(updatedTasks).map((task) => task.id),
            ),
          ),
          ...touchMutation(),
        });
      },
      removeResource: (index) => {
        const { tasks, resources, config, plannerMeta } = get();
        const removed = resources[index];
        const updatedResources = resources.filter((_, idx) => idx !== index);
        const updatedTasks = removed
          ? tasks.map((task) => ({
              ...task,
              feDevs: task.feDevs.filter((name) => name !== removed.name),
              beDevs: task.beDevs.filter((name) => name !== removed.name),
              androidDevs: task.androidDevs.filter((name) => name !== removed.name),
              iosDevs: task.iosDevs.filter((name) => name !== removed.name),
              qcs: task.qcs.filter((name) => name !== removed.name),
              productManagers: (task.productManagers ?? []).filter((name) => name !== removed.name),
            }))
          : tasks;
        set({
          ...buildWithPlannerMeta(
            updatedTasks,
            updatedResources,
            config,
            markTaskIdsNeedRemark(
              plannerMeta,
              activeSprintTasks(updatedTasks).map((task) => task.id),
            ),
          ),
          ...touchMutation(),
        });
      },
      applyJiraResourceRenames: (renames) => {
        // Server already persisted renames — do not touchMutation (autosave would overwrite with stale short names).
        const { tasks, resources, config, plannerMeta } = get();
        if (renames.length === 0) {
          const cleared = resources.map((resource) => ({ ...resource, nickname: undefined }));
          set({
            ...buildWithPlannerMeta(tasks, cleared, config, plannerMeta),
          });
          return;
        }
        const renameMap = new Map(
          renames
            .map((row) => [row.from.trim(), row.to.trim()] as const)
            .filter(([from, to]) => from && to && from !== to),
        );
        const remap = (name: string) => renameMap.get(name) ?? name;
        const updatedResources = resources.map((resource) => {
          const nextName = remap(resource.name);
          return { ...resource, name: nextName, nickname: undefined };
        });
        const updatedTasks = tasks.map((task) => ({
          ...task,
          feDevs: task.feDevs.map(remap),
          beDevs: task.beDevs.map(remap),
          androidDevs: task.androidDevs.map(remap),
          iosDevs: task.iosDevs.map(remap),
          qcs: task.qcs.map(remap),
          productManagers: (task.productManagers ?? []).map(remap),
        }));
        set({
          ...buildWithPlannerMeta(
            updatedTasks,
            updatedResources,
            config,
            markTaskIdsNeedRemark(
              plannerMeta,
              activeSprintTasks(updatedTasks).map((task) => task.id),
            ),
          ),
        });
      },
      clearResourceNicknames: () => {
        // Server already cleared nicknames — mirror locally without marking dirty.
        const { tasks, resources, config, plannerMeta } = get();
        const cleared = resources.map((resource) => ({ ...resource, nickname: undefined }));
        set({
          ...buildWithPlannerMeta(tasks, cleared, config, plannerMeta),
        });
      },
      applyPeopleSchedule: (patch) => {
        const { tasks, resources, config, plannerMeta } = get();
        set({
          ...buildWithPlannerMeta(tasks, resources, { ...config, ...patch }, plannerMeta),
        });
      },
      updateConfig: (patch) => {
        const { tasks, resources, config, plannerMeta } = get();
        const merged = normalizeConfig({ ...config, ...patch });
        if (patch.sprintStartDate) {
          merged.planningSunday = patch.sprintStartDate;
        }
        set({
          ...buildWithPlannerMeta(
            tasks,
            resources,
            merged,
            markTaskIdsNeedRemark(
              plannerMeta,
              activeSprintTasks(tasks).map((task) => task.id),
            ),
          ),
          ...touchMutation(),
        });
      },
      startNewSprint: async (options) => {
        const { tasks, resources, config, plannerMeta } = get();
        const requestedStart = options?.sprintStartDate?.trim() ?? "";
        const sprintStartDate =
          /^\d{4}-\d{2}-\d{2}$/.test(requestedStart) &&
          !Number.isNaN(parseCalendarDate(requestedStart).getTime())
            ? requestedStart
            : todayDateKey();
        const requestedEnd = options?.sprintEndDate?.trim() ?? "";
        const customEnd =
          options?.normalSprint === false &&
          /^\d{4}-\d{2}-\d{2}$/.test(requestedEnd) &&
          !Number.isNaN(parseCalendarDate(requestedEnd).getTime())
            ? requestedEnd
            : null;
        const shared = options?.sharedSettings ?? SPRINT_SETTINGS_DEFAULTS;
        const nextConfig = normalizeConfig(
          withSharedSprintSettings(
            {
              ...createDefaultConfig(),
              ...config,
              sprintStartDate,
              planningSunday: sprintStartDate,
              sprintEndDate: customEnd,
              replanAsOf: null,
            },
            shared,
          ),
        );
        const carryOverTasks = buildCarryOverTasks(tasks, options?.carryRemainingByTaskId);
        const keptIds = new Set(carryOverTasks.map((task) => task.id));
        const preservedOrder = plannerMeta.dashboardTaskOrder.filter((id) => keptIds.has(id));
        const seedMeta: PlannerMeta = {
          ...defaultPlannerMeta(),
          uatTrackingEnabled: plannerMeta.uatTrackingEnabled,
          dashboardTaskOrder: preservedOrder,
          estimatedBaselineCapturedAt: plannerMeta.estimatedBaselineCapturedAt,
          snapshot1ReleaseByTaskId: Object.fromEntries(
            Object.entries(plannerMeta.snapshot1ReleaseByTaskId).filter(([id]) => keptIds.has(id)),
          ),
          snapshot1TakenAt: plannerMeta.snapshot1TakenAt,
        };
        // Everyone starts the new sprint with its full capacity.
        const sprintResources = withFullSprintCapacity(resources, nextConfig);
        const built = buildWithPlannerMeta(carryOverTasks, sprintResources, nextConfig, seedMeta, {
          rescheduleCur: true,
        });
        const dashboardTaskOrder =
          preservedOrder.length > 0
            ? preservedOrder
            : buildDashboardTaskOrder(activeSprintTasks(built.tasks), built.result);
        const nextPlannerMeta: PlannerMeta = {
          ...built.plannerMeta,
          uatTrackingEnabled: plannerMeta.uatTrackingEnabled,
          dashboardTaskOrder,
        };
        // Archive the closing sprint and save the new board in one server transaction; the live
        // board only changes here once both are saved.
        const squadId = get().activeSquadId;
        if (!squadId) throw new Error("No squad is open. The live board was left unchanged.");
        const started = await startSprintOnServer({
          squadId,
          archive: { tasks, resources, config },
          board: {
            tasks: built.tasks,
            resources: built.resources,
            config: built.config,
            plannerMeta: nextPlannerMeta,
            timelineStartDate: get().timelineStartDate,
            baseUpdatedAt: get().lastServerUpdatedAt,
          },
        });
        set({
          ...built,
          plannerMeta: nextPlannerMeta,
          sprintBoardGeneration: get().sprintBoardGeneration + 1,
          ...touchMutation(),
        });
        get().markPlannerSyncedToServer(started.updatedAt, get().lastLocalMutationAt);
        if (started.keptResources.length > 0) get().mergeServerResources(started.keptResources);
      },
      restoreSprintFromHistory: (snapshot) => {
        const nextConfig = normalizeConfig(
          snapshot.sharedSettings ? withSharedSprintSettings(snapshot.config, snapshot.sharedSettings) : snapshot.config,
        );
        const built = buildWithPlannerMeta(
          snapshot.tasks,
          snapshot.resources,
          nextConfig,
          defaultPlannerMeta(),
          { rescheduleCur: true, preserveDuplicateStoryLinks: true },
        );
        const dashboardTaskOrder = buildDashboardTaskOrder(
          activeSprintTasks(built.tasks),
          built.result,
        );
        set({
          ...built,
          plannerMeta: {
            ...built.plannerMeta,
            uatTrackingEnabled: true,
            dashboardTaskOrder,
          },
          sprintBoardGeneration: get().sprintBoardGeneration + 1,
          ...touchMutation(),
        });
      },
      hydrateFromServer: (data, options) => {
        const force = Boolean(options?.force);
        const localMutationAt = force ? null : get().lastLocalMutationAt;
        const serverUpdatedAt =
          typeof data.serverUpdatedAt === "string" ? data.serverUpdatedAt : null;
        if (
          !force &&
          shouldSkipIncomingPlannerSnapshot({
            incomingUpdatedAt: serverUpdatedAt,
            localMutationAt,
            knownServerUpdatedAt: get().lastServerUpdatedAt,
          })
        ) {
          // Stale GET or unsynced local edits — keep the in-memory board (including new rows).
          return;
        }
        const mergedMeta = mergePlannerMetaPatch(data.plannerMeta);
        const mergedTasks = mergeIncomingTasksWithCurrent(data.tasks, force ? [] : get().tasks, {
          keepLocalOnly: !force && Boolean(localMutationAt),
        });
        const normalizedConfig = normalizeConfig(data.config);
        const built = buildState(
          mergedTasks.map((t) => normalizeTask(t)),
          normalizeResourceCapacities(data.resources, normalizedConfig),
          normalizedConfig,
        );
        const finalized = finalizePlannerBuild(built, mergedMeta);
        set({
          ...finalized,
          timelineStartDate:
            typeof data.timelineStartDate === "string" ? data.timelineStartDate : null,
          lastLocalMutationAt: force
            ? null
            : built.removedDuplicateTaskIds.length > 0
              ? new Date().toISOString()
              : localMutationAt,
          lastServerUpdatedAt: serverUpdatedAt ?? (force ? null : get().lastServerUpdatedAt),
          ...(options?.squadId ? { activeSquadId: options.squadId, boardSquadId: options.squadId } : {}),
        });
      },
      openSquadBoard: (squadId, data) => {
        if (!data) {
          const today = todayDateKey();
          set({
            ...buildWithPlannerMeta(
              [],
              [],
              normalizeConfig({
                ...createDefaultConfig(),
                sprintStartDate: today,
                planningSunday: today,
              }),
              defaultPlannerMeta(),
            ),
            plannerMeta: defaultPlannerMeta(),
            timelineStartDate: null,
            lastLocalMutationAt: null,
            lastServerUpdatedAt: null,
            activeSquadId: squadId,
            boardSquadId: squadId,
          });
          return;
        }
        get().hydrateFromServer(data, { force: true, squadId });
      },
      rebaseOntoServerSnapshot: (data, keepLocalTaskIds) => {
        const keepIds = new Set(keepLocalTaskIds);
        const localKeptById = new Map(
          get().tasks.filter((task) => keepIds.has(task.id)).map((task) => [task.id, task]),
        );
        const serverTasks = mergeIncomingTasksWithCurrent(data.tasks, get().tasks);
        const serverIds = new Set(serverTasks.map((task) => task.id));
        // Server rows win except the ones we just changed; our rows missing on the server (new imports) are appended.
        const mergedTasks = [
          ...serverTasks.map((task) => localKeptById.get(task.id) ?? task),
          ...[...localKeptById.values()].filter((task) => !serverIds.has(task.id)),
        ];
        const serverMeta = mergePlannerMetaPatch(data.plannerMeta);
        const localNeedRemark = (get().plannerMeta.taskIdsNeedRemark ?? []).filter((id) => keepIds.has(id));
        const mergedMeta: PlannerMeta = {
          ...serverMeta,
          taskIdsNeedRemark: [...new Set([...(serverMeta.taskIdsNeedRemark ?? []), ...localNeedRemark])],
        };
        const serverConfig = normalizeConfig(data.config);
        const built = buildState(
          mergedTasks.map((task) => normalizeTask(task)),
          normalizeResourceCapacities(data.resources, serverConfig),
          serverConfig,
        );
        set({
          ...finalizePlannerBuild(built, mergedMeta),
          timelineStartDate: typeof data.timelineStartDate === "string" ? data.timelineStartDate : null,
          lastServerUpdatedAt: data.serverUpdatedAt ?? get().lastServerUpdatedAt,
          ...touchMutation(),
        });
      },
      replaceWithServerSnapshot: (data) => {
        set({ lastLocalMutationAt: null, lastServerUpdatedAt: null });
        get().hydrateFromServer(data);
      },
      markProgressNow: (scope) => {
        set((s) => {
          const iso = new Date().toISOString();
          const nextConfig = normalizeConfig({ ...s.config, replanAsOf: iso });
          const markedIds = new Set(markProgressTaskIds(activeSprintTasks(s.tasks), scope));
          const baseMeta = ensureEstimatedBaseline(s.plannerMeta, s.result, iso);
          const nextMeta: PlannerMeta = {
            ...baseMeta,
            uatTrackingEnabled: true,
            rulesVersion: PLANNER_META_RULES_VERSION,
            replanAsOf: iso,
          };
          const built = buildWithPlannerMeta(s.tasks, s.resources, nextConfig, nextMeta, {
            rescheduleCur: true,
            markProgressTaskIds: markedIds,
            previousSchedule: s.result,
          });
          const dashboardTaskOrder = buildDashboardTaskOrder(activeSprintTasks(built.tasks), built.result);
          return {
            ...built,
            plannerMeta: clearTaskIdsFromNeedRemark(
              {
                ...built.plannerMeta,
                uatTrackingEnabled: true,
                replanAsOf: iso,
                dashboardTaskOrder,
              },
              [...markedIds],
            ),
            ...touchMutation(),
          };
        });
      },
    });
    },
    {
      name: "planner-store",
      // Write the board to localStorage at most every 500 ms (flushed when the page is hidden or closed).
      storage: createJSONStorage(() => {
        // No storage while rendering on the server (same as the default localStorage storage).
        if (typeof window === "undefined") throw new Error("localStorage is not available on the server");
        return plannerStorage;
      }),
      partialize: ({
        tasks,
        resources,
        config,
        plannerMeta,
        timelineStartDate,
        activeSquadId,
        boardSquadId,
        lastLocalMutationAt,
        lastServerUpdatedAt,
      }) => ({
        tasks,
        resources,
        config,
        plannerMeta,
        timelineStartDate,
        activeSquadId,
        boardSquadId,
        lastLocalMutationAt,
        lastServerUpdatedAt,
      }),
      merge: mergePersistedWithDerived,
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    },
  ),
);
