/**
 * Reads and writes a squad's planner board (config, holidays, meta, tasks, people) in the database.
 * Public entry: the save lives here; the read path and helpers live in ./squadStorage/.
 */
import { PublicError } from "@/lib/http/publicError";
import { inOrder } from "@/lib/db/inOrder";
import { SPRINT_SETTINGS_DEFAULTS } from "@/lib/scheduler/sharedSprintSettings";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { sharedSettingsViolations, sprintLifecycleViolations } from "@/lib/planner/sprintLifecycleGuard";
import { sanitizeSquadKey } from "./permissions";
import {
  buildResourceRow,
  buildTaskRows,
  childrenFromStored,
  diffRows,
  rowKey,
  sortedChildren,
  taskDataFromStored,
  type StoredTaskFallback,
  type TaskRows,
} from "./boardRows";
import { asJson, asRecord, asStringArray, defaultConfig, toReleaseStrategy, toTheme } from "./squadStorage/payload";
import {
  DEFAULT_MAX_RESOURCES,
  DEFAULT_MAX_TASKS,
  StalePlannerWriteError,
  type WriteSquadPlannerOptions,
} from "./squadStorage/writeOptions";
import { bulkIfMany, pickKeptMemberResources, type KeptPlannerResource } from "./squadStorage/resources";

export { StalePlannerWriteError, type WriteSquadPlannerOptions } from "./squadStorage/writeOptions";
export { pickKeptMemberResources, type KeptPlannerResource } from "./squadStorage/resources";
export { readSquadPlannerState } from "./squadStorage/readBoard";
export { readSquadBoardVersion } from "./squadStorage/boardVersion";

async function ensureSquadExists(squadId: string): Promise<void> {
  const existing = await prisma.squad.findUnique({ where: { id: squadId }, select: { id: true } });
  if (!existing) {
    throw new PublicError(`Unknown squad "${squadId}". Provision it in user management first.`);
  }
}

/**
 * Save the squad's board in one transaction. Throws `StalePlannerWriteError` when the stored board is newer
 * than `options.baseUpdatedAt`, and `PublicError` on size limits or role guard violations.
 * Writes only the rows that changed, and keeps capacity rows of people who still belong to the squad.
 * @returns The new board version and the capacity rows kept although the client did not send them.
 */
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
    // Serialize saves per squad even before the squad has a SprintConfig row (first save of a new
    // squad): the second save waits here, then sees the first one's version and gets 409.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`planner-save:${safe}`}))`;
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
      const [storedConfig, storedHolidays, storedMeta, storedTasks, sharedRow, sharedHolidays] = await inOrder([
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

    if (options?.inTransaction) await options.inTransaction(tx);

    // Weekend and release times are the super admin's: never taken from the client's payload.
    const sharedCalendarRow = await tx.sprintSettings.findUnique({
      where: { id: 1 },
      select: { weekendDays: true, releaseCutoffHour: true, nextDayReleaseHour: true },
    });
    const sharedCalendar = {
      weekendDays: sharedCalendarRow?.weekendDays?.length
        ? sharedCalendarRow.weekendDays
        : SPRINT_SETTINGS_DEFAULTS.weekendDays,
      releaseCutoffHour: sharedCalendarRow?.releaseCutoffHour ?? SPRINT_SETTINGS_DEFAULTS.releaseCutoffHour,
      nextDayReleaseHour: sharedCalendarRow?.nextDayReleaseHour ?? SPRINT_SETTINGS_DEFAULTS.nextDayReleaseHour,
    };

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
        ...sharedCalendar,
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
        ...(options?.newSprint ? sharedCalendar : {}),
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

    const nextHolidays = [...new Set(holidays)].sort();
    const storedHolidays = (await tx.squadHoliday.findMany({ where: { squadId: safe }, select: { date: true } }))
      .map((row) => row.date)
      .sort();
    if (rowKey(storedHolidays) !== rowKey(nextHolidays)) {
      await tx.squadHoliday.deleteMany({ where: { squadId: safe } });
      if (nextHolidays.length > 0) {
        await tx.squadHoliday.createMany({ data: nextHolidays.map((date) => ({ squadId: safe, date })) });
      }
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

    // ----- Read what is stored (one query per table) -----
    const [storedTasks, previousResources, mapRows, storedBaselines, storedRemarks, storedOrder] = await inOrder([
      tx.task.findMany({
        where: { squadId: safe },
        include: {
          assignees: { select: { role: true, resourceName: true } },
          tags: { select: { tag: true } },
          jiraLink: { include: { subtasks: true } },
        },
      }),
      tx.resource.findMany({
        where: { squadId: safe },
        select: {
          name: true,
          position: true,
          type: true,
          capacityHours: true,
          ownershipMode: true,
          ourSquadHours: true,
          nickname: true,
          jiraAccountId: true,
          userId: true,
        },
      }),
      tx.jiraAssigneeMap.findMany({ where: { squadId: safe }, select: { resourceName: true, jiraAccountId: true } }),
      tx.taskEstimatedBaseline.findMany({ where: { squadId: safe }, select: { taskId: true, releaseAt: true } }),
      tx.taskNeedRemark.findMany({ where: { squadId: safe }, select: { taskId: true } }),
      tx.dashboardTaskOrder.findMany({ where: { squadId: safe }, orderBy: { position: "asc" }, select: { taskId: true } }),
    ]);

    // ----- People (capacity rows), keyed by name -----
    // Person keys survive a stale client that leaves them out: saved rows and the Jira map both know them.
    const previousAccountByName = new Map<string, string>();
    for (const row of [...previousResources, ...mapRows.map((m) => ({ name: m.resourceName, jiraAccountId: m.jiraAccountId }))]) {
      const key = row.name.trim().toLowerCase();
      if (row.jiraAccountId && !previousAccountByName.has(key)) previousAccountByName.set(key, row.jiraAccountId);
    }
    const previousUserByAccount = new Map(
      previousResources
        .filter((row) => row.jiraAccountId && row.userId)
        .map((row) => [row.jiraAccountId as string, row.userId as string] as const),
    );
    const seenResourceNames = new Set<string>();
    const nextResources = resources
      .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
      .map((raw, index) => buildResourceRow(raw, index, previousAccountByName))
      .filter((row) => {
        if (seenResourceNames.has(row.name)) return false;
        seenResourceNames.add(row.name);
        return true;
      });

    // A person whose home or borrow is this squad keeps their capacity row even when this save does not list it:
    // Access / Borrow add rows on the server, and a board opened before that must not erase them.
    // People leave a squad through Access (soft remove) or a home move, which update the home/borrow first.
    const [homeRows, borrowRows] = await inOrder([
      tx.personHome.findMany({ where: { squadId: safe }, select: { jiraAccountId: true } }),
      tx.personBorrow.findMany({ where: { borrowingSquadId: safe }, select: { homeAccountId: true } }),
    ]);
    const memberAccounts = new Set([
      ...homeRows.map((row) => row.jiraAccountId),
      ...borrowRows.map((row) => row.homeAccountId),
    ]);
    const keptRows = pickKeptMemberResources(previousResources, nextResources, memberAccounts);
    keptResources = keptRows.map((row) => ({
      name: row.name,
      type: row.type,
      ...(row.capacityHours != null ? { capacityHours: row.capacityHours } : {}),
      ...(row.ownershipMode != null ? { ownershipMode: row.ownershipMode } : {}),
      ...(row.ourSquadHours != null ? { ourSquadHours: row.ourSquadHours } : {}),
      ...(row.nickname ? { nickname: row.nickname } : {}),
      jiraAccountId: row.jiraAccountId as string,
    }));
    const keptNames = new Set(keptRows.map((row) => row.name));

    const storedResourceText = new Map(
      // userId is relinked separately below, so it is not part of the comparison.
      previousResources.map((row) => [
        row.name,
        rowKey({
          name: row.name,
          position: row.position,
          type: row.type,
          capacityHours: row.capacityHours,
          ownershipMode: row.ownershipMode,
          ourSquadHours: row.ourSquadHours,
          nickname: row.nickname,
          jiraAccountId: row.jiraAccountId,
        }),
      ] as const),
    );
    const resourceDiff = bulkIfMany(diffRows(storedResourceText, nextResources, (row) => row.name, rowKey), (row) => row.name);
    const removedResourceNames = resourceDiff.removed.filter((name) => !keptNames.has(name));
    if (removedResourceNames.length > 0) {
      await tx.resource.deleteMany({ where: { squadId: safe, name: { in: removedResourceNames } } });
    }
    for (const row of resourceDiff.changed) {
      // Updated in place: the row id stays, so task assignees and the Jira map stay linked.
      await tx.resource.update({ where: { squadId_name: { squadId: safe, name: row.name } }, data: row });
    }
    if (resourceDiff.added.length > 0) {
      await tx.resource.createMany({
        data: resourceDiff.added.map((row) => ({
          ...row,
          squadId: safe,
          userId: row.jiraAccountId ? (previousUserByAccount.get(row.jiraAccountId) ?? null) : null,
        })),
      });
    }

    // ----- Tasks, keyed by id; child rows are replaced only for tasks whose children changed -----
    const fallbackByTaskId = new Map<string, StoredTaskFallback>(
      storedTasks.map((row) => [
        row.id,
        {
          jiraAssigneeName: row.jiraAssigneeName,
          jiraSprintId: row.jiraSprintId,
          jiraSprintName: row.jiraSprintName,
          jiraSprintState: row.jiraSprintState,
          parentIssueKey: row.jiraLink?.parentIssueKey ?? null,
          syncedFields: row.jiraLink?.syncedFields ?? null,
          otherSubtasks: row.jiraLink?.otherSubtasks ?? null,
          subtaskStatusByKey: new Map((row.jiraLink?.subtasks ?? []).map((sub) => [sub.key, sub.status])),
        },
      ]),
    );
    const seenTaskIds = new Set<string>();
    const nextTasks: TaskRows[] = [];
    tasks
      .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
      .forEach((raw) => {
        const id = typeof raw.id === "string" && raw.id ? raw.id : crypto.randomUUID();
        if (seenTaskIds.has(id)) return;
        seenTaskIds.add(id);
        nextTasks.push(buildTaskRows(raw, nextTasks.length, id, fallbackByTaskId.get(id)));
      });
    const taskIds = new Set(nextTasks.map((row) => row.data.id));

    const storedTaskText = new Map(storedTasks.map((row) => [row.id, rowKey(taskDataFromStored(row))] as const));
    const storedChildrenText = new Map(
      storedTasks.map((row) => [row.id, rowKey(sortedChildren(childrenFromStored(row)))] as const),
    );
    const taskDiff = bulkIfMany(
      diffRows(storedTaskText, nextTasks, (row) => row.data.id, (row) => rowKey(row.data)),
      (row) => row.data.id,
    );
    const recreatedIds = new Set(taskDiff.removed);
    const childrenChanged = nextTasks.filter((row) => {
      const before = storedChildrenText.get(row.data.id);
      return before !== undefined && !recreatedIds.has(row.data.id) && before !== rowKey(sortedChildren(row.children));
    });

    if (taskDiff.removed.length > 0) {
      await tx.task.deleteMany({ where: { squadId: safe, id: { in: taskDiff.removed } } });
    }
    if (taskDiff.added.length > 0) {
      await tx.task.createMany({ data: taskDiff.added.map((row) => ({ ...row.data, squadId: safe })) });
    }
    for (const row of taskDiff.changed) {
      const { id, ...data } = row.data;
      await tx.task.update({ where: { id }, data });
    }

    const replaceChildIds = childrenChanged.map((row) => row.data.id);
    if (replaceChildIds.length > 0) {
      await tx.taskAssignee.deleteMany({ where: { taskId: { in: replaceChildIds } } });
      await tx.taskTag.deleteMany({ where: { taskId: { in: replaceChildIds } } });
      await tx.taskJiraLink.deleteMany({ where: { taskId: { in: replaceChildIds } } });
    }
    const childWrites = [...taskDiff.added, ...childrenChanged];
    const assigneeRows = childWrites.flatMap((row) =>
      row.children.assignees.map((item) => ({ taskId: row.data.id, role: item.role, resourceName: item.resourceName })),
    );
    const tagRows = childWrites.flatMap((row) => row.children.tags.map((tag) => ({ taskId: row.data.id, tag })));
    const linkRows = childWrites.flatMap((row) =>
      row.children.link
        ? [
            {
              taskId: row.data.id,
              parentIssueKey: row.children.link.parentIssueKey,
              lastPushedAt: row.children.link.lastPushedAt,
              lastPulledAt: row.children.link.lastPulledAt,
              syncedFields:
                row.children.link.syncedFields == null ? Prisma.DbNull : asJson(row.children.link.syncedFields),
              otherSubtasks:
                row.children.link.otherSubtasks.length === 0 ? Prisma.DbNull : asJson(row.children.link.otherSubtasks),
            },
          ]
        : [],
    );
    const subtaskRows = childWrites.flatMap((row) =>
      row.children.link ? row.children.subtasks.map((sub) => ({ taskId: row.data.id, ...sub })) : [],
    );
    if (assigneeRows.length > 0) await tx.taskAssignee.createMany({ data: assigneeRows });
    if (tagRows.length > 0) await tx.taskTag.createMany({ data: tagRows });
    if (linkRows.length > 0) await tx.taskJiraLink.createMany({ data: linkRows });
    if (subtaskRows.length > 0) await tx.taskJiraSubtask.createMany({ data: subtaskRows });

    // ----- Relink by name / account in one statement each (no per-row queries) -----
    await tx.$executeRaw`
      UPDATE "TaskAssignee" AS a SET "resourceId" = r."id"
      FROM "Task" AS t, "Resource" AS r
      WHERE a."taskId" = t."id"
        AND t."squadId" = ${safe}
        AND r."squadId" = ${safe}
        AND r."name" = a."resourceName"
        AND a."resourceId" IS DISTINCT FROM r."id"`;
    await tx.$executeRaw`
      UPDATE "Resource" AS r SET "userId" = u."id"
      FROM "User" AS u
      WHERE r."squadId" = ${safe}
        AND r."jiraAccountId" IS NOT NULL
        AND u."jiraAccountId" = r."jiraAccountId"
        AND r."userId" IS DISTINCT FROM u."id"`;
    await tx.$executeRaw`
      UPDATE "JiraAssigneeMap" AS m SET "resourceId" = r."id"
      FROM "Resource" AS r
      WHERE m."squadId" = ${safe}
        AND r."squadId" = ${safe}
        AND r."name" = m."resourceName"
        AND m."resourceId" IS DISTINCT FROM r."id"`;

    // ----- Mark Progress baselines, Need remark, dashboard order: rewritten only when they changed -----
    const baselineRows = Object.entries(snapshot1)
      .filter(([taskId, releaseAt]) => taskIds.has(taskId) && typeof releaseAt === "string")
      .map(([taskId, releaseAt]) => ({ squadId: safe, taskId, releaseAt: releaseAt as string }));
    const baselineText = (rows: Array<{ taskId: string; releaseAt: string }>) =>
      rowKey([...rows].map((row) => `${row.taskId}=${row.releaseAt}`).sort());
    if (baselineText(storedBaselines) !== baselineText(baselineRows)) {
      await tx.taskEstimatedBaseline.deleteMany({ where: { squadId: safe } });
      if (baselineRows.length > 0) await tx.taskEstimatedBaseline.createMany({ data: baselineRows });
    }

    const remarkRows = [...new Set(needRemark)].filter((taskId) => taskIds.has(taskId)).map((taskId) => ({ squadId: safe, taskId }));
    if (rowKey(storedRemarks.map((row) => row.taskId).sort()) !== rowKey(remarkRows.map((row) => row.taskId).sort())) {
      await tx.taskNeedRemark.deleteMany({ where: { squadId: safe } });
      if (remarkRows.length > 0) await tx.taskNeedRemark.createMany({ data: remarkRows });
    }

    const orderIds = [...new Set(dashboardOrder)].filter((taskId) => taskIds.has(taskId));
    if (rowKey(storedOrder.map((row) => row.taskId)) !== rowKey(orderIds)) {
      await tx.dashboardTaskOrder.deleteMany({ where: { squadId: safe } });
      if (orderIds.length > 0) {
        await tx.dashboardTaskOrder.createMany({
          data: orderIds.map((taskId, position) => ({ squadId: safe, taskId, position })),
        });
      }
    }
  },
    { maxWait: 20_000, timeout: 120_000 },
  );

  return { updatedAt: writtenUpdatedAt, keptResources };
}
