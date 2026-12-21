/** Clean-up of stories, people and config read from storage or the server (old field names, bad numbers). */
import { SPRINT_SETTINGS_DEFAULTS } from "@/lib/scheduler/sharedSprintSettings";
import { totalWorkingHoursForSprint } from "@/lib/scheduler/calendar";
import { normalizeJiraSyncedFields, normalizeOtherSubtasks } from "@/lib/tracker/shared";
import { coerceAssigneesForRole } from "@/lib/planner/resourceIdentity";
import { normalizeMobileAppFlag } from "@/lib/settings/boardSettings";
import type { Config, Resource, Task } from "@/lib/scheduler/types";
import { normalizeTaskStatus } from "@/lib/scheduler/taskStatus";
import { normalizeReplanStep } from "../replanMerge";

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

const normalizeOptionalHours = (value: number | null | undefined): number | null =>
  value != null && Number.isFinite(value) ? Math.max(0, value) : null;

/** One story with every field present and in range; maps the old mobile field names. */
export const normalizeTask = (task: Task): Task => {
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
          ...(Array.isArray(task.jira.otherSubtasks)
            ? { otherSubtasks: normalizeOtherSubtasks(task.jira.otherSubtasks) ?? [] }
            : {}),
          ...(task.jira.syncedFields ? { syncedFields: normalizeJiraSyncedFields(task.jira.syncedFields) } : {}),
        }
      : undefined,
  };
};

/** Clamp each person's hours to 0…the sprint's real total (hours per day × working days). */
export const normalizeResourceCapacities = (resources: Resource[], config: Config): Resource[] => {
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

export const normalizeConfig = (config: Config): Config => ({
  ...config,
  workdayStartHour: config.workdayStartHour ?? SPRINT_SETTINGS_DEFAULTS.workdayStartHour,
  replanAsOf: config.replanAsOf ?? null,
});

/**
 * Apply the planner's role rules to the Jira baseline (the values "Needs push" compares against), so a person the
 * planner never keeps in a role — e.g. an Other squad dev on a Jira [BE] subtask — is not an unpushed change.
 * @param jira - Normalized Jira meta of a task.
 * @param resources - Squad roster.
 * @param technical - Technical Task: FE/BE people are never kept.
 * @returns Jira meta with baseline names coerced like the role columns; unchanged when there is no baseline.
 */
export const coerceJiraBaselineToRoster = (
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
