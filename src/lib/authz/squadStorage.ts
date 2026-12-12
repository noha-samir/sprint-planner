import { PublicError } from "@/lib/http/publicError";
import { SPRINT_SETTINGS_DEFAULTS } from "@/lib/scheduler/sharedSprintSettings";
import {
  Prisma,
  type AssigneeRole,
  type OwnershipMode,
  type ResourceType,
  type TaskReplanStep,
  type Theme,
  type ReleaseStrategy,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { normalizeMobileAppFlag } from "@/lib/scheduler/mobilePlatform";
import { buildJiraSyncedFields, normalizeJiraSyncedFields } from "@/lib/integrations/jira/syncedFields";
import { sharedSettingsViolations, sprintLifecycleViolations } from "@/lib/planner/sprintLifecycleGuard";
import { sanitizeSquadKey } from "./permissions";

const EMPTY_PLANNER_PAYLOAD = {
  tasks: [],
  resources: [],
  config: null,
  plannerMeta: null,
  timelineStartDate: null,
  updatedAt: null,
};

const asJson = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;

const defaultConfig = () => ({
  sprintStartDate: new Date().toISOString().slice(0, 10),
  planningSunday: new Date().toISOString().slice(0, 10),
  extraHolidays: [] as string[],
  hoursPerDay: SPRINT_SETTINGS_DEFAULTS.hoursPerDay,
  sprintWorkingDays: 10,
  sprintEndDate: null as string | null,
  theme: "ocean" as const,
  releaseStrategy: SPRINT_SETTINGS_DEFAULTS.defaultReleaseStrategy,
  workdayStartHour: SPRINT_SETTINGS_DEFAULTS.workdayStartHour as number | null,
  replanAsOf: null as string | null,
});

const asStringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const toTheme = (value: unknown): Theme => {
  if (value === "sunset" || value === "forest" || value === "ocean") return value;
  return "ocean";
};

const toReleaseStrategy = (value: unknown): ReleaseStrategy => {
  if (value === "latestReleaseOnly" || value === "earliestStoriesFirst") return value;
  return "earliestStoriesFirst";
};

const toJiraSprintState = (value: unknown): "active" | "future" | "closed" | "none" | null => {
  if (value === "active" || value === "future" || value === "closed" || value === "none") return value;
  return null;
};

const toReplanStep = (value: unknown): TaskReplanStep | null => {
  if (
    value === "Start" ||
    value === "FE" ||
    value === "Integration" ||
    value === "QC" ||
    value === "Buffer"
  ) {
    return value;
  }
  return null;
};

const parseDateTime = (value: unknown): Date | null => {
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

export class StalePlannerWriteError extends Error {
  serverUpdatedAt: string | null;

  constructor(serverUpdatedAt: string | null) {
    super("Planner state was updated elsewhere. Reload and retry.");
    this.name = "StalePlannerWriteError";
    this.serverUpdatedAt = serverUpdatedAt;
  }
}

export type WriteSquadPlannerOptions = {
  /** Client's last known server updatedAt. Required when server already has state. */
  baseUpdatedAt?: string | null;
  /** Max tasks accepted in one write (DoS guard). */
  maxTasks?: number;
  maxResources?: number;
  /**
   * Who is saving, when not a super admin. "editor": refuse sprint dates and settings, holidays,
   * Mark Progress and buffer hours (the EM's). "em": refuse hours per day, workday start and holidays
   * unless a new sprint takes the shared settings (the super admin's).
   */
  guardSprintLifecycle?: "editor" | "em";
};

const DEFAULT_MAX_TASKS = 500;
const DEFAULT_MAX_RESOURCES = 200;

async function ensureSquadExists(squadId: string): Promise<void> {
  const existing = await prisma.squad.findUnique({ where: { id: squadId }, select: { id: true } });
  if (!existing) {
    throw new PublicError(`Unknown squad "${squadId}". Provision it in user management first.`);
  }
}

export async function readSquadPlannerState(squadId: string): Promise<Record<string, unknown>> {
  const safe = sanitizeSquadKey(squadId);
  if (!safe) return { ...EMPTY_PLANNER_PAYLOAD };

  const [config, meta, holidays, tasks, resources] = await Promise.all([
    prisma.sprintConfig.findUnique({ where: { squadId: safe } }),
    prisma.plannerMeta.findUnique({
      where: { squadId: safe },
      include: {
        estimatedBaselines: true,
        needRemarkTasks: true,
        dashboardOrder: { orderBy: { position: "asc" } },
      },
    }),
    prisma.squadHoliday.findMany({ where: { squadId: safe }, orderBy: { date: "asc" } }),
    prisma.task.findMany({
      where: { squadId: safe },
      include: {
        assignees: true,
        tags: true,
        jiraLink: { include: { subtasks: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.resource.findMany({ where: { squadId: safe }, orderBy: { createdAt: "asc" } }),
  ]);

  if (!config && !meta && tasks.length === 0 && resources.length === 0) {
    return { ...EMPTY_PLANNER_PAYLOAD };
  }

  const configPayload = config
    ? {
        sprintStartDate: config.sprintStartDate,
        planningSunday: config.planningSunday,
        extraHolidays: holidays.map((row) => row.date),
        hoursPerDay: config.hoursPerDay,
        sprintWorkingDays: config.sprintWorkingDays,
        sprintEndDate: config.sprintEndDate ?? null,
        theme: config.theme,
        releaseStrategy: config.releaseStrategy,
        workdayStartHour: config.workdayStartHour ?? undefined,
        replanAsOf: config.replanAsOf,
      }
    : null;

  const plannerMeta = meta
    ? {
        snapshot1ReleaseByTaskId: Object.fromEntries(
          meta.estimatedBaselines.map((row) => [row.taskId, row.releaseAt]),
        ),
        snapshot1TakenAt: meta.snapshot1TakenAt,
        estimatedBaselineCapturedAt: meta.estimatedBaselineCapturedAt,
        uatTrackingEnabled: meta.uatTrackingEnabled,
        curScheduleSnapshot: meta.curScheduleSnapshot ?? null,
        curScheduleTakenAt: meta.curScheduleTakenAt,
        taskIdsNeedRemark: meta.needRemarkTasks.map((row) => row.taskId),
        dashboardTaskOrder: meta.dashboardOrder.map((row) => row.taskId),
        rulesVersion: meta.rulesVersion,
        replanAsOf: meta.replanAsOf,
      }
    : null;

  const updatedAtCandidates = [config?.updatedAt, meta?.updatedAt].filter(Boolean) as Date[];
  const updatedAt =
    updatedAtCandidates.length > 0
      ? new Date(Math.max(...updatedAtCandidates.map((d) => d.getTime()))).toISOString()
      : null;

  return {
    tasks: tasks.map((task) => {
      const feDevs = task.assignees.filter((a) => a.role === "FE").map((a) => a.resourceName);
      const beDevs = task.assignees.filter((a) => a.role === "BE").map((a) => a.resourceName);
      const androidDevs = task.assignees
        .filter((a) => a.role === "ANDROID" || (a.role as string) === "MO")
        .map((a) => a.resourceName);
      const iosDevs = task.assignees.filter((a) => a.role === "IOS").map((a) => a.resourceName);
      const qcs = task.assignees.filter((a) => a.role === "QC").map((a) => a.resourceName);
      const productManagers = task.assignees
        .filter((a) => a.role === "PM")
        .map((a) => a.resourceName);
      return {
        id: task.id,
        storyName: task.storyName,
        storyLink: task.storyLink,
        tags: task.tags.map((row) => row.tag),
        taskNotes: task.taskNotes,
        poPriority: task.poPriority,
        status: task.status,
        feDevs,
        feHours: task.feHours,
        beDevs,
        beHours: task.beHours,
        androidDevs,
        androidHours: task.androidHours,
        iosDevs,
        iosHours: task.iosHours,
        needsIos: task.needsIos,
        mobileApp: normalizeMobileAppFlag(
          (task as { mobileApp?: string }).mobileApp ?? "none",
        ),
        moStartDate: task.moStartDate
          ? task.moStartDate.toISOString().slice(0, 10)
          : null,
        integrationHours: task.integrationHours,
        integrationFlags: {
          needsDevOps: task.needsDevOps,
          needsCdc: task.needsCdc,
          needsDbSync: task.needsDbSync,
          needsOtherSquad: task.needsOtherSquad,
          needsThirdParty: task.needsThirdParty,
        },
        qcs,
        qcHours: task.qcHours,
        productManagers,
        bufferHours: task.bufferHours,
        replanFromStep: task.replanFromStep,
        carryToNextSprint: task.carryToNextSprint,
        carriedFromPreviousSprint: task.carriedFromPreviousSprint,
        remainingFeHours: task.remainingFeHours,
        remainingBeHours: task.remainingBeHours,
        remainingAndroidHours: task.remainingAndroidHours,
        remainingIosHours: task.remainingIosHours,
        remainingQcHours: task.remainingQcHours,
        remainingIntegrationHours: task.remainingIntegrationHours,
        remainingBufferHours: task.remainingBufferHours,
        releaseGroup: task.releaseGroup ?? undefined,
        issueType: task.issueType ?? undefined,
        isEmStory: task.isEmStory,
        isPmStory: task.isPmStory,
        jiraAssigneeName: task.jiraAssigneeName ?? null,
        jiraSprintId: task.jiraSprintId ?? null,
        jiraSprintName: task.jiraSprintName ?? null,
        jiraSprintState: task.jiraSprintState ?? null,
        jira: task.jiraLink
          ? {
              parentIssueKey: task.jiraLink.parentIssueKey,
              lastPushedAt: task.jiraLink.lastPushedAt?.toISOString() ?? null,
              lastPulledAt: task.jiraLink.lastPulledAt?.toISOString() ?? null,
              subtasks: task.jiraLink.subtasks.map((sub) => ({
                key: sub.key,
                role: (sub.role as string) === "mo" ? "android" : sub.role,
                assigneeName: sub.assigneeName,
                hours: sub.hours,
                ...(sub.status ? { status: sub.status } : {}),
              })),
              // No snapshot yet (linked before Needs push existed): treat the saved values as in sync with Jira.
              syncedFields:
                normalizeJiraSyncedFields(task.jiraLink.syncedFields) ??
                buildJiraSyncedFields({
                  storyName: task.storyName,
                  status: task.status,
                  feHours: task.feHours,
                  beHours: task.beHours,
                  androidHours: task.androidHours,
                  iosHours: task.iosHours,
                  needsIos: task.needsIos,
                  qcHours: task.qcHours,
                  feDevs,
                  beDevs,
                  androidDevs,
                  iosDevs,
                  qcs,
                  productManagers,
                }),
            }
          : undefined,
      };
    }),
    resources: resources.map((resource) => ({
      name: resource.name,
      type: resource.type,
      capacityHours: resource.capacityHours ?? undefined,
      ownershipMode: resource.ownershipMode ?? undefined,
      ourSquadHours: resource.ourSquadHours ?? undefined,
      nickname: resource.nickname ?? undefined,
      jiraAccountId: resource.jiraAccountId ?? undefined,
    })),
    config: configPayload,
    plannerMeta,
    timelineStartDate: config?.timelineStartDate ?? null,
    updatedAt,
  };
}

/**
 * Saved capacity rows to keep although the incoming board does not list them: the person still has a home or
 * borrow on this squad, and no incoming row has their account id or name.
 * @param previous - Rows saved before this write.
 * @param incoming - Rows this write is about to save.
 * @param memberAccounts - Jira account ids with a home or borrow on the squad.
 * @returns The previous rows to re-insert.
 */
export const pickKeptMemberResources = <T extends { name: string; jiraAccountId: string | null }>(
  previous: T[],
  incoming: Array<{ name: string; jiraAccountId: string | null }>,
  memberAccounts: Set<string>,
): T[] => {
  const incomingAccounts = new Set(
    incoming.map((row) => row.jiraAccountId).filter((id): id is string => Boolean(id)),
  );
  const incomingNames = new Set(incoming.map((row) => row.name.trim().toLowerCase()));
  return previous.filter(
    (row) =>
      Boolean(row.jiraAccountId) &&
      memberAccounts.has(row.jiraAccountId as string) &&
      !incomingAccounts.has(row.jiraAccountId as string) &&
      !incomingNames.has(row.name.trim().toLowerCase()),
  );
};

/** A capacity row the save kept because its person still belongs to the squad, though the client did not send it. */
export type KeptPlannerResource = {
  name: string;
  type: ResourceType;
  capacityHours?: number;
  ownershipMode?: OwnershipMode;
  ourSquadHours?: number;
  nickname?: string;
  jiraAccountId: string;
};

export async function writeSquadPlannerState(
  squadId: string,
  payload: Record<string, unknown>,
  options?: WriteSquadPlannerOptions,
): Promise<{ updatedAt: string; keptResources: KeptPlannerResource[] }> {
  const safe = sanitizeSquadKey(squadId);
  if (!safe) throw new PublicError("Invalid squad id");

  await ensureSquadExists(safe);

  const maxTasks = options?.maxTasks ?? DEFAULT_MAX_TASKS;
  const maxResources = options?.maxResources ?? DEFAULT_MAX_RESOURCES;
  const tasks = Array.isArray(payload.tasks) ? payload.tasks : [];
  const resources = Array.isArray(payload.resources) ? payload.resources : [];
  if (tasks.length > maxTasks) {
    throw new PublicError(`Too many tasks (max ${maxTasks}).`);
  }
  if (resources.length > maxResources) {
    throw new PublicError(`Too many resources (max ${maxResources}).`);
  }

  const configRaw = asRecord(payload.config);
  const defaults = defaultConfig();
  const holidays = asStringArray(configRaw.extraHolidays);
  const sprintStartDate =
    typeof configRaw.sprintStartDate === "string" ? configRaw.sprintStartDate : defaults.sprintStartDate;
  const planningSunday =
    typeof configRaw.planningSunday === "string" ? configRaw.planningSunday : defaults.planningSunday;
  const hoursPerDay = Number.isFinite(Number(configRaw.hoursPerDay))
    ? Number(configRaw.hoursPerDay)
    : defaults.hoursPerDay;
  const sprintWorkingDays = Number.isFinite(Number(configRaw.sprintWorkingDays))
    ? Number(configRaw.sprintWorkingDays)
    : defaults.sprintWorkingDays;
  const sprintEndDate =
    typeof configRaw.sprintEndDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(configRaw.sprintEndDate.trim())
      ? configRaw.sprintEndDate.trim()
      : null;
  const theme = toTheme(configRaw.theme ?? defaults.theme);
  const releaseStrategy = toReleaseStrategy(configRaw.releaseStrategy ?? defaults.releaseStrategy);
  const workdayStartHour = Number.isFinite(Number(configRaw.workdayStartHour))
    ? Number(configRaw.workdayStartHour)
    : null;
  const replanAsOf = typeof configRaw.replanAsOf === "string" ? configRaw.replanAsOf : null;
  const timelineStartDate =
    typeof payload.timelineStartDate === "string" ? payload.timelineStartDate : null;

  const metaRaw = asRecord(payload.plannerMeta);
  const snapshot1 = asRecord(metaRaw.snapshot1ReleaseByTaskId);
  const needRemark = asStringArray(metaRaw.taskIdsNeedRemark);
  const dashboardOrder = asStringArray(metaRaw.dashboardTaskOrder);

  const baseUpdatedAt = options?.baseUpdatedAt ?? null;
  const baseMs = baseUpdatedAt && Number.isFinite(Date.parse(baseUpdatedAt)) ? Date.parse(baseUpdatedAt) : null;

  let writtenUpdatedAt = new Date().toISOString();
  let keptResources: KeptPlannerResource[] = [];

  await prisma.$transaction(
    async (tx) => {
    // Lock sprint config row (or determine empty board) before overwrite.
    const locked = await tx.$queryRaw<Array<{ updatedAt: Date }>>`
      SELECT "updatedAt" FROM "SprintConfig" WHERE "squadId" = ${safe} FOR UPDATE
    `;
    const serverUpdatedAt = locked[0]?.updatedAt ?? null;
    if (serverUpdatedAt) {
      const serverMs = serverUpdatedAt.getTime();
      if (baseMs == null) {
        throw new StalePlannerWriteError(serverUpdatedAt.toISOString());
      }
      if (serverMs > baseMs) {
        throw new StalePlannerWriteError(serverUpdatedAt.toISOString());
      }
    }

    if (options?.guardSprintLifecycle) {
      const [storedConfig, storedHolidays, storedMeta, storedTasks, sharedRow, sharedHolidays] = await Promise.all([
        tx.sprintConfig.findUnique({ where: { squadId: safe } }),
        tx.squadHoliday.findMany({ where: { squadId: safe }, select: { date: true } }),
        tx.plannerMeta.findUnique({
          where: { squadId: safe },
          select: { replanAsOf: true, uatTrackingEnabled: true },
        }),
        tx.task.findMany({ where: { squadId: safe }, select: { id: true, bufferHours: true } }),
        tx.sprintSettings.findUnique({ where: { id: 1 } }),
        tx.publicHoliday.findMany({ select: { date: true } }),
      ]);
      const storedState = {
        config: storedConfig,
        holidays: storedHolidays.map((row) => row.date),
        meta: storedMeta,
        bufferByTaskId: new Map(storedTasks.map((row) => [row.id, row.bufferHours ?? 0])),
      };
      const nextState = {
        config: {
          sprintStartDate,
          planningSunday,
          sprintEndDate,
          sprintWorkingDays,
          hoursPerDay,
          workdayStartHour,
          releaseStrategy,
          replanAsOf,
        },
        holidays,
        metaReplanAsOf: typeof metaRaw.replanAsOf === "string" ? metaRaw.replanAsOf : null,
        tasks: tasks.map((task) => {
          const row = asRecord(task);
          return { id: String(row.id ?? ""), bufferHours: Number(row.bufferHours) || 0 };
        }),
      };
      if (options.guardSprintLifecycle === "editor") {
        const violations = sprintLifecycleViolations(storedState, nextState);
        if (violations.length > 0) {
          throw new PublicError(
            `Only the squad's engineering manager or a super admin can change ${violations.join(", ")}.`,
            403,
          );
        }
      } else {
        const violations = sharedSettingsViolations(storedState, nextState, {
          hoursPerDay: sharedRow?.hoursPerDay ?? SPRINT_SETTINGS_DEFAULTS.hoursPerDay,
          workdayStartHour: sharedRow?.workdayStartHour ?? SPRINT_SETTINGS_DEFAULTS.workdayStartHour,
          holidays: sharedHolidays.map((row) => row.date),
        });
        if (violations.length > 0) {
          throw new PublicError(`Only a super admin can change ${violations.join(", ")}.`, 403);
        }
      }
    }

    await tx.sprintConfig.upsert({
      where: { squadId: safe },
      create: {
        squadId: safe,
        sprintStartDate,
        planningSunday,
        hoursPerDay,
        sprintWorkingDays,
        sprintEndDate,
        theme,
        releaseStrategy,
        workdayStartHour,
        replanAsOf,
        timelineStartDate,
      },
      update: {
        sprintStartDate,
        planningSunday,
        hoursPerDay,
        sprintWorkingDays,
        sprintEndDate,
        theme,
        releaseStrategy,
        workdayStartHour,
        replanAsOf,
        timelineStartDate,
      },
    });

    const configAfter = await tx.sprintConfig.findUnique({
      where: { squadId: safe },
      select: { updatedAt: true },
    });
    if (configAfter?.updatedAt) {
      writtenUpdatedAt = configAfter.updatedAt.toISOString();
    }

    await tx.squadHoliday.deleteMany({ where: { squadId: safe } });
    if (holidays.length > 0) {
      await tx.squadHoliday.createMany({
        data: [...new Set(holidays)].map((date) => ({ squadId: safe, date })),
      });
    }

    await tx.plannerMeta.upsert({
      where: { squadId: safe },
      create: {
        squadId: safe,
        snapshot1TakenAt: typeof metaRaw.snapshot1TakenAt === "string" ? metaRaw.snapshot1TakenAt : null,
        estimatedBaselineCapturedAt:
          typeof metaRaw.estimatedBaselineCapturedAt === "string"
            ? metaRaw.estimatedBaselineCapturedAt
            : null,
        uatTrackingEnabled: Boolean(metaRaw.uatTrackingEnabled),
        curScheduleSnapshot:
          metaRaw.curScheduleSnapshot === undefined || metaRaw.curScheduleSnapshot === null
            ? Prisma.DbNull
            : asJson(metaRaw.curScheduleSnapshot),
        curScheduleTakenAt:
          typeof metaRaw.curScheduleTakenAt === "string" ? metaRaw.curScheduleTakenAt : null,
        rulesVersion:
          typeof metaRaw.rulesVersion === "number" && Number.isFinite(metaRaw.rulesVersion)
            ? metaRaw.rulesVersion
            : 2,
        replanAsOf: typeof metaRaw.replanAsOf === "string" ? metaRaw.replanAsOf : null,
      },
      update: {
        snapshot1TakenAt: typeof metaRaw.snapshot1TakenAt === "string" ? metaRaw.snapshot1TakenAt : null,
        estimatedBaselineCapturedAt:
          typeof metaRaw.estimatedBaselineCapturedAt === "string"
            ? metaRaw.estimatedBaselineCapturedAt
            : null,
        uatTrackingEnabled: Boolean(metaRaw.uatTrackingEnabled),
        curScheduleSnapshot:
          metaRaw.curScheduleSnapshot === undefined || metaRaw.curScheduleSnapshot === null
            ? Prisma.DbNull
            : asJson(metaRaw.curScheduleSnapshot),
        curScheduleTakenAt:
          typeof metaRaw.curScheduleTakenAt === "string" ? metaRaw.curScheduleTakenAt : null,
        rulesVersion:
          typeof metaRaw.rulesVersion === "number" && Number.isFinite(metaRaw.rulesVersion)
            ? metaRaw.rulesVersion
            : 2,
        replanAsOf: typeof metaRaw.replanAsOf === "string" ? metaRaw.replanAsOf : null,
      },
    });

    await tx.taskEstimatedBaseline.deleteMany({ where: { squadId: safe } });
    await tx.taskNeedRemark.deleteMany({ where: { squadId: safe } });
    await tx.dashboardTaskOrder.deleteMany({ where: { squadId: safe } });

    // Clients without subtask status support (stale tabs, older deploys) must not wipe saved statuses.
    const previousSubtaskStatuses = await tx.taskJiraSubtask.findMany({
      where: { jiraLink: { task: { squadId: safe } }, status: { not: null } },
      select: { taskId: true, key: true, status: true },
    });
    const previousSubtaskStatusByKey = new Map(
      previousSubtaskStatuses.map((row) => [`${row.taskId}:${row.key}`, row.status]),
    );
    // Same for Needs push snapshots: a save without one keeps the stored snapshot for the same Jira issue.
    const previousSyncedFieldRows = await tx.taskJiraLink.findMany({
      where: { task: { squadId: safe }, syncedFields: { not: Prisma.DbNull } },
      select: { taskId: true, parentIssueKey: true, syncedFields: true },
    });
    const previousSyncedFieldsByTaskId = new Map(
      previousSyncedFieldRows.map((row) => [row.taskId, row]),
    );
    // Same for the Jira issue assignee: a task saved without the field (stale tab) keeps the stored name.
    const previousJiraAssigneeRows = await tx.task.findMany({
      where: { squadId: safe, jiraAssigneeName: { not: null } },
      select: { id: true, jiraAssigneeName: true },
    });
    const previousJiraAssigneeByTaskId = new Map(
      previousJiraAssigneeRows.map((row) => [row.id, row.jiraAssigneeName]),
    );
    const previousJiraSprintRows = await tx.task.findMany({
      where: { squadId: safe, jiraSprintState: { not: null } },
      select: { id: true, jiraSprintId: true, jiraSprintName: true, jiraSprintState: true },
    });
    const previousJiraSprintByTaskId = new Map(previousJiraSprintRows.map((row) => [row.id, row]));

    // Preserve person keys across replace-all so capacity stays linked to User.
    const previousResources = await tx.resource.findMany({
      where: { squadId: safe },
      select: {
        name: true,
        type: true,
        capacityHours: true,
        ownershipMode: true,
        ourSquadHours: true,
        nickname: true,
        jiraAccountId: true,
        userId: true,
      },
    });
    const previousAccountByName = new Map(
      previousResources
        .filter((row) => row.jiraAccountId)
        .map((row) => [row.name.trim().toLowerCase(), row.jiraAccountId as string] as const),
    );
    const previousUserByAccount = new Map(
      previousResources
        .filter((row) => row.jiraAccountId && row.userId)
        .map((row) => [row.jiraAccountId as string, row.userId as string] as const),
    );
    const mapRows = await tx.jiraAssigneeMap.findMany({
      where: { squadId: safe },
      select: { resourceName: true, jiraAccountId: true },
    });
    for (const row of mapRows) {
      const key = row.resourceName.trim().toLowerCase();
      if (!previousAccountByName.has(key) && row.jiraAccountId) {
        previousAccountByName.set(key, row.jiraAccountId);
      }
    }

    await tx.task.deleteMany({ where: { squadId: safe } });
    await tx.resource.deleteMany({ where: { squadId: safe } });

    const resourceRows = resources
      .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
      .map((resource) => {
        const type: ResourceType =
          resource.type === "FE" ||
          resource.type === "BE" ||
          resource.type === "MO" ||
          resource.type === "QC" ||
          resource.type === "PM" ||
          resource.type === "OtherSquad"
            ? resource.type
            : "BE";
        const ownershipMode: OwnershipMode | null =
          resource.ownershipMode === "fullyMine" || resource.ownershipMode === "shared"
            ? resource.ownershipMode
            : null;
        const name = typeof resource.name === "string" ? resource.name : "Unnamed";
        const fromPayload =
          typeof resource.jiraAccountId === "string" && resource.jiraAccountId.trim()
            ? resource.jiraAccountId.trim()
            : null;
        const jiraAccountId =
          fromPayload ?? previousAccountByName.get(name.trim().toLowerCase()) ?? null;
        return {
          name,
          type,
          capacityHours:
            resource.capacityHours === undefined || resource.capacityHours === null
              ? undefined
              : Number(resource.capacityHours),
          ownershipMode: ownershipMode ?? undefined,
          ourSquadHours:
            resource.ourSquadHours === undefined || resource.ourSquadHours === null
              ? undefined
              : Number(resource.ourSquadHours),
          nickname: typeof resource.nickname === "string" ? resource.nickname : undefined,
          jiraAccountId,
          userId: jiraAccountId ? previousUserByAccount.get(jiraAccountId) ?? null : null,
        };
      })
      .map((resource) => ({
        squadId: safe,
        name: resource.name,
        type: resource.type,
        capacityHours: resource.capacityHours ?? null,
        ownershipMode: resource.ownershipMode ?? null,
        ourSquadHours: resource.ourSquadHours ?? null,
        nickname: resource.nickname ?? null,
        jiraAccountId: resource.jiraAccountId,
        userId: resource.userId,
      }));

    // A person whose home or borrow is this squad keeps their capacity row even when this save does not list it:
    // Access / People & Jira / Borrow add rows on the server, and a board opened before that must not erase them.
    // Removing someone from a squad goes through releaseMembership, which drops the home/borrow first.
    const memberAccounts = new Set([
      ...(
        await tx.personHome.findMany({ where: { squadId: safe }, select: { jiraAccountId: true } })
      ).map((row) => row.jiraAccountId),
      ...(
        await tx.personBorrow.findMany({ where: { borrowingSquadId: safe }, select: { homeAccountId: true } })
      ).map((row) => row.homeAccountId),
    ]);
    const keptRows = pickKeptMemberResources(previousResources, resourceRows, memberAccounts);
    for (const row of keptRows) {
      resourceRows.push({
        squadId: safe,
        name: row.name,
        type: row.type,
        capacityHours: row.capacityHours,
        ownershipMode: row.ownershipMode,
        ourSquadHours: row.ourSquadHours,
        nickname: row.nickname,
        jiraAccountId: row.jiraAccountId,
        userId: row.userId,
      });
    }
    keptResources = keptRows.map((row) => ({
      name: row.name,
      type: row.type,
      ...(row.capacityHours != null ? { capacityHours: row.capacityHours } : {}),
      ...(row.ownershipMode != null ? { ownershipMode: row.ownershipMode } : {}),
      ...(row.ourSquadHours != null ? { ourSquadHours: row.ourSquadHours } : {}),
      ...(row.nickname ? { nickname: row.nickname } : {}),
      jiraAccountId: row.jiraAccountId as string,
    }));

    if (resourceRows.length > 0) {
      await tx.resource.createMany({ data: resourceRows });
    }

    // Relink userId for any account that already has an Access User.
    const accountIds = [
      ...new Set(resourceRows.map((row) => row.jiraAccountId).filter((id): id is string => Boolean(id))),
    ];
    if (accountIds.length > 0) {
      const users = await tx.user.findMany({
        where: { jiraAccountId: { in: accountIds } },
        select: { id: true, jiraAccountId: true },
      });
      for (const user of users) {
        if (!user.jiraAccountId) continue;
        await tx.resource.updateMany({
          where: { squadId: safe, jiraAccountId: user.jiraAccountId },
          data: { userId: user.id },
        });
      }
    }

    const resourceIdByName = new Map(
      (
        await tx.resource.findMany({
          where: { squadId: safe },
          select: { id: true, name: true },
        })
      ).map((row) => [row.name, row.id] as const),
    );

    const normalizedTasks = tasks
      .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
      .map((task) => {
        const id = typeof task.id === "string" && task.id ? task.id : crypto.randomUUID();
        const flags = asRecord(task.integrationFlags);
        return { id, task, flags };
      });
    const taskIds = new Set(normalizedTasks.map((row) => row.id));

    if (normalizedTasks.length > 0) {
      await tx.task.createMany({
        data: normalizedTasks.map(({ id, task, flags }) => ({
          id,
          squadId: safe,
          storyName: typeof task.storyName === "string" ? task.storyName : "",
          storyLink: typeof task.storyLink === "string" ? task.storyLink : "",
          taskNotes: typeof task.taskNotes === "string" ? task.taskNotes : "",
          poPriority:
            task.poPriority === null || task.poPriority === undefined ? null : Number(task.poPriority) || null,
          status: typeof task.status === "string" ? task.status : "TODO",
          feHours: Number(task.feHours) || 0,
          beHours: Number(task.beHours) || 0,
          androidHours: Number(task.androidHours ?? task.moHours) || 0,
          iosHours: Number(task.iosHours) || 0,
          needsIos: Boolean(task.needsIos),
          mobileApp: (() => {
            const raw = typeof task.mobileApp === "string" ? task.mobileApp.trim().toLowerCase() : "none";
            return raw === "star" || raw === "hubs" ? raw : "none";
          })(),
          moStartDate: (() => {
            const raw = typeof task.moStartDate === "string" ? task.moStartDate.trim() : "";
            if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
            return new Date(`${raw}T00:00:00.000Z`);
          })(),
          integrationHours: Number(task.integrationHours) || 0,
          qcHours: Number(task.qcHours) || 0,
          bufferHours: Number(task.bufferHours) || 0,
          needsDevOps: Boolean(flags.needsDevOps),
          needsCdc: Boolean(flags.needsCdc),
          needsDbSync: Boolean(flags.needsDbSync),
          needsOtherSquad: Boolean(flags.needsOtherSquad),
          needsThirdParty: Boolean(flags.needsThirdParty),
          replanFromStep: toReplanStep(task.replanFromStep),
          carryToNextSprint: Boolean(task.carryToNextSprint),
          carriedFromPreviousSprint: Boolean(task.carriedFromPreviousSprint),
          remainingFeHours:
            task.remainingFeHours != null && Number.isFinite(Number(task.remainingFeHours))
              ? Number(task.remainingFeHours)
              : null,
          remainingBeHours:
            task.remainingBeHours != null && Number.isFinite(Number(task.remainingBeHours))
              ? Number(task.remainingBeHours)
              : null,
          remainingAndroidHours:
            task.remainingAndroidHours != null && Number.isFinite(Number(task.remainingAndroidHours))
              ? Number(task.remainingAndroidHours)
              : null,
          remainingIosHours:
            task.remainingIosHours != null && Number.isFinite(Number(task.remainingIosHours))
              ? Number(task.remainingIosHours)
              : null,
          remainingQcHours:
            task.remainingQcHours != null && Number.isFinite(Number(task.remainingQcHours))
              ? Number(task.remainingQcHours)
              : null,
          remainingIntegrationHours:
            task.remainingIntegrationHours != null && Number.isFinite(Number(task.remainingIntegrationHours))
              ? Number(task.remainingIntegrationHours)
              : null,
          remainingBufferHours:
            task.remainingBufferHours != null && Number.isFinite(Number(task.remainingBufferHours))
              ? Number(task.remainingBufferHours)
              : null,
          releaseGroup: typeof task.releaseGroup === "string" ? task.releaseGroup : null,
          issueType: typeof task.issueType === "string" && task.issueType.trim() ? task.issueType.trim() : null,
          isEmStory: Boolean(task.isEmStory),
          isPmStory: Boolean(task.isPmStory),
          jiraAssigneeName:
            task.jiraAssigneeName === undefined
              ? (previousJiraAssigneeByTaskId.get(id) ?? null)
              : typeof task.jiraAssigneeName === "string" && task.jiraAssigneeName.trim()
                ? task.jiraAssigneeName.trim()
                : null,
          ...(() => {
            if (task.jiraSprintState === undefined) {
              const previous = previousJiraSprintByTaskId.get(id);
              return {
                jiraSprintId: previous?.jiraSprintId ?? null,
                jiraSprintName: previous?.jiraSprintName ?? null,
                jiraSprintState: previous?.jiraSprintState ?? null,
              };
            }
            const state = toJiraSprintState(task.jiraSprintState);
            if (state === "active" || state === "future" || state === "closed") {
              const idValue = Number(task.jiraSprintId);
              return {
                jiraSprintId: Number.isFinite(idValue) ? idValue : null,
                jiraSprintName:
                  typeof task.jiraSprintName === "string" && task.jiraSprintName.trim()
                    ? task.jiraSprintName.trim()
                    : null,
                jiraSprintState: state,
              };
            }
            return {
              jiraSprintId: null,
              jiraSprintName: null,
              jiraSprintState: state,
            };
          })(),
        })),
      });
    }

    const assigneeRows: Array<{
      taskId: string;
      role: AssigneeRole;
      resourceName: string;
      resourceId: string | null;
    }> = [];
    const tagRows: Array<{ taskId: string; tag: string }> = [];
    const jiraLinks: Array<{
      taskId: string;
      parentIssueKey: string;
      lastPushedAt: Date | null;
      lastPulledAt: Date | null;
      syncedFields: Prisma.InputJsonValue | typeof Prisma.DbNull;
    }> = [];
    const jiraSubtasks: Array<{
      taskId: string;
      key: string;
      role: "fe" | "be" | "android" | "ios";
      assigneeName: string;
      hours: number;
      status: string | null;
    }> = [];

    for (const { id, task } of normalizedTasks) {
      const pushAssignees = (names: string[], role: AssigneeRole) => {
        for (const name of names) {
          const trimmed = name.trim();
          if (!trimmed) continue;
          assigneeRows.push({
            taskId: id,
            role,
            resourceName: trimmed,
            resourceId: resourceIdByName.get(trimmed) ?? null,
          });
        }
      };
      pushAssignees(asStringArray(task.feDevs), "FE");
      pushAssignees(asStringArray(task.beDevs), "BE");
      const androidNames =
        asStringArray(task.androidDevs).length > 0
          ? asStringArray(task.androidDevs)
          : asStringArray(task.moDevs);
      pushAssignees(androidNames, "ANDROID");
      pushAssignees(asStringArray(task.iosDevs), "IOS");
      pushAssignees(asStringArray(task.qcs), "QC");
      pushAssignees(asStringArray(task.productManagers), "PM");

      for (const tag of [...new Set(asStringArray(task.tags))]) {
        tagRows.push({ taskId: id, tag });
      }

      const jira = asRecord(task.jira);
      const parentIssueKey = typeof jira.parentIssueKey === "string" ? jira.parentIssueKey : "";
      if (parentIssueKey) {
        const previousSynced = previousSyncedFieldsByTaskId.get(id);
        const syncedFields =
          normalizeJiraSyncedFields(jira.syncedFields) ??
          (previousSynced?.parentIssueKey === parentIssueKey
            ? normalizeJiraSyncedFields(previousSynced.syncedFields)
            : undefined);
        jiraLinks.push({
          taskId: id,
          parentIssueKey,
          lastPushedAt: parseDateTime(jira.lastPushedAt),
          lastPulledAt: parseDateTime(jira.lastPulledAt),
          syncedFields: syncedFields ? asJson(syncedFields) : Prisma.DbNull,
        });
        const subtasks = Array.isArray(jira.subtasks) ? jira.subtasks : [];
        for (const row of subtasks) {
          if (!row || typeof row !== "object") continue;
          const sub = row as Record<string, unknown>;
          const key = typeof sub.key === "string" ? sub.key : "";
          if (!key) continue;
          const role =
            sub.role === "be"
              ? "be"
              : sub.role === "ios"
                ? "ios"
                : sub.role === "android" || sub.role === "mo"
                  ? "android"
                  : "fe";
          jiraSubtasks.push({
            taskId: id,
            key,
            role,
            assigneeName: typeof sub.assigneeName === "string" ? sub.assigneeName : "",
            hours: Number(sub.hours) || 0,
            status:
              typeof sub.status === "string" && sub.status.trim()
                ? sub.status.trim()
                : (previousSubtaskStatusByKey.get(`${id}:${key}`) ?? null),
          });
        }
      }
    }

    if (assigneeRows.length > 0) await tx.taskAssignee.createMany({ data: assigneeRows });
    if (tagRows.length > 0) await tx.taskTag.createMany({ data: tagRows });
    if (jiraLinks.length > 0) await tx.taskJiraLink.createMany({ data: jiraLinks });
    if (jiraSubtasks.length > 0) await tx.taskJiraSubtask.createMany({ data: jiraSubtasks });

    const baselineRows = Object.entries(snapshot1)
      .filter(([taskId, releaseAt]) => taskIds.has(taskId) && typeof releaseAt === "string")
      .map(([taskId, releaseAt]) => ({
        squadId: safe,
        taskId,
        releaseAt: releaseAt as string,
      }));
    if (baselineRows.length > 0) {
      await tx.taskEstimatedBaseline.createMany({ data: baselineRows });
    }

    const remarkRows = needRemark.filter((taskId) => taskIds.has(taskId)).map((taskId) => ({
      squadId: safe,
      taskId,
    }));
    if (remarkRows.length > 0) {
      await tx.taskNeedRemark.createMany({ data: remarkRows });
    }

    const orderRows = dashboardOrder
      .map((taskId, position) => ({ squadId: safe, taskId, position }))
      .filter((row) => taskIds.has(row.taskId));
    if (orderRows.length > 0) {
      await tx.dashboardTaskOrder.createMany({ data: orderRows });
    }
  },
    { maxWait: 20_000, timeout: 120_000 },
  );

  return { updatedAt: writtenUpdatedAt, keptResources };
}

export async function deleteSquadPlannerState(squadId: string): Promise<void> {
  const safe = sanitizeSquadKey(squadId);
  if (!safe) return;
  await prisma.$transaction([
    prisma.task.deleteMany({ where: { squadId: safe } }),
    prisma.resource.deleteMany({ where: { squadId: safe } }),
    prisma.squadHoliday.deleteMany({ where: { squadId: safe } }),
    prisma.plannerMeta.deleteMany({ where: { squadId: safe } }),
    prisma.sprintConfig.deleteMany({ where: { squadId: safe } }),
  ]);
}
