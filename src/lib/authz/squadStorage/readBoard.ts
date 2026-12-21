/**
 * Read path: loads a squad's board from the database and maps it to the client payload shape.
 */
import { prisma } from "@/lib/db/prisma";
import { normalizeMobileAppFlag } from "@/lib/settings/boardSettings";
import { buildJiraSyncedFields, normalizeJiraSyncedFields, normalizeOtherSubtasks } from "@/lib/tracker/shared";
import { sanitizeSquadKey } from "../permissions";

/** `{ otherSubtasks }` when the story has stored sub-tasks without a role tag; nothing otherwise. */
const otherSubtasksField = (value: unknown) => {
  const refs = normalizeOtherSubtasks(value) ?? [];
  return refs.length > 0 ? { otherSubtasks: refs } : {};
};

const EMPTY_PLANNER_PAYLOAD = {
  tasks: [],
  resources: [],
  config: null,
  plannerMeta: null,
  timelineStartDate: null,
  updatedAt: null,
};

/**
 * Load the squad's board from the database and shape it like the client payload
 * (tasks, resources, config, plannerMeta, timelineStartDate, updatedAt).
 * Returns an empty payload for an invalid squad id or a squad with no board yet.
 */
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
      orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    }),
    prisma.resource.findMany({
      where: { squadId: safe },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    }),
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
        weekendDays: config.weekendDays,
        releaseCutoffHour: config.releaseCutoffHour,
        nextDayReleaseHour: config.nextDayReleaseHour,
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
              ...otherSubtasksField(task.jiraLink.otherSubtasks),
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
