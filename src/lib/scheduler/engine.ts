/**
 * Scheduling engine: turns stories, people and sprint settings into a dated timeline per story.
 */
import {
  advanceByWorkingHours,
  getProductionReleaseDateFrom,
  getScheduleEpoch,
  getSprintWindowEnd,
  resolveUatReleaseDate,
} from "./calendar";
import { resolveRemainingEffort, type RemainingEffort } from "./remainingEffort";
import { alignReleaseGroups, normalizeReleaseGroup } from "./releaseGroups";
import {
  isExcludedFromSchedule,
  hasNoComputedReleaseDates,
} from "./taskStatus";
import { buildPlannedOrder } from "./engine/plannedOrder";
import {
  maxEnd,
  maxOfEnds,
  minStart,
  resolveAssignees,
  resolveBufferWindow,
  resolveMobileReadyAt,
  splitHours,
} from "./engine/taskMath";
import { resolveThursdayReleaseScope } from "./calendar";
import { scheduleWorkItems, type DisciplineWorkItem } from "./engine/workQueue";

import type {
  Config,
  Resource,
  ScheduleResult,
  ScheduledBlock,
  ScheduledTask,
  Task,
} from "./types";

/**
 * Builds the sprint schedule. Orders the stories, books FE/BE/mobile work per person,
 * then integration, QC and buffer, and computes UAT and production release dates.
 * Excluded stories are returned with no dates.
 */
export const schedule = (tasks: Task[], resources: Resource[], config: Config): ScheduleResult => {
  const feAvailability = new Map<string, Date>();
  const beAvailability = new Map<string, Date>();
  const androidAvailability = new Map<string, Date>();
  const iosAvailability = new Map<string, Date>();
  const qcAvailability = new Map<string, Date>();
  const epoch = getScheduleEpoch(config);

  resources.forEach((resource) => {
    if (resource.type === "FE") feAvailability.set(resource.name, new Date(epoch));
    if (resource.type === "BE") beAvailability.set(resource.name, new Date(epoch));
    if (resource.type === "MO") {
      androidAvailability.set(resource.name, new Date(epoch));
      iosAvailability.set(resource.name, new Date(epoch));
    }
    if (resource.type === "QC") qcAvailability.set(resource.name, new Date(epoch));
  });

  const sprintEndDate = getSprintWindowEnd(config);
  const sorted = buildPlannedOrder(tasks, resources, config);
  const taskMetaById = new Map(sorted.map((task) => [task.id, task]));
  const taskOrderIndex = new Map<string, number>(sorted.map((task, index) => [task.id, index]));
  const remainingById = new Map<string, RemainingEffort>();
  const feAssigneesById = new Map<string, string[]>();
  const beAssigneesById = new Map<string, string[]>();
  const androidAssigneesById = new Map<string, string[]>();
  const iosAssigneesById = new Map<string, string[]>();
  const qcAssigneesById = new Map<string, string[]>();

  sorted.forEach((task) => {
    if (isExcludedFromSchedule(task.status)) return;
    remainingById.set(task.id, resolveRemainingEffort(task));
    feAssigneesById.set(task.id, resolveAssignees(task.feDevs, "Unassigned-FE"));
    beAssigneesById.set(task.id, resolveAssignees(task.beDevs, "Unassigned-BE"));
    androidAssigneesById.set(task.id, resolveAssignees(task.androidDevs, "Unassigned-MO"));
    iosAssigneesById.set(task.id, resolveAssignees(task.iosDevs, "Unassigned-MO"));
    qcAssigneesById.set(task.id, resolveAssignees(task.qcs, "Unassigned-QC"));
  });

  const feWorkItems: DisciplineWorkItem[] = [];
  const beWorkItems: DisciplineWorkItem[] = [];
  const androidWorkItems: DisciplineWorkItem[] = [];
  const iosWorkItems: DisciplineWorkItem[] = [];
  sorted.forEach((task) => {
    const remaining = remainingById.get(task.id);
    if (!remaining) return;
    const orderIndex = taskOrderIndex.get(task.id) ?? Number.MAX_SAFE_INTEGER;
    const feAssignees = feAssigneesById.get(task.id) ?? [];
    const feChunks = splitHours(remaining.feHours, feAssignees.length);
    feAssignees.forEach((assignee, index) => {
      if (feChunks[index] <= 0) return;
      feWorkItems.push({
        taskId: task.id,
        assignee,
        remainingHours: feChunks[index],
        readyAt: new Date(epoch),
        poPriority: task.poPriority,
        orderIndex,
      });
    });

    const beAssignees = beAssigneesById.get(task.id) ?? [];
    const beChunks = splitHours(remaining.beHours, beAssignees.length);
    beAssignees.forEach((assignee, index) => {
      if (beChunks[index] <= 0) return;
      beWorkItems.push({
        taskId: task.id,
        assignee,
        remainingHours: beChunks[index],
        readyAt: new Date(epoch),
        poPriority: task.poPriority,
        orderIndex,
      });
    });

    const mobileReadyAt = resolveMobileReadyAt(task, epoch, config);
    const androidAssignees = androidAssigneesById.get(task.id) ?? [];
    const androidChunks = splitHours(remaining.androidHours, androidAssignees.length);
    androidAssignees.forEach((assignee, index) => {
      if (androidChunks[index] <= 0) return;
      androidWorkItems.push({
        taskId: task.id,
        assignee,
        remainingHours: androidChunks[index],
        readyAt: mobileReadyAt,
        poPriority: task.poPriority,
        orderIndex,
      });
    });

    const iosAssignees = iosAssigneesById.get(task.id) ?? [];
    const iosChunks = splitHours(remaining.iosHours, iosAssignees.length);
    iosAssignees.forEach((assignee, index) => {
      if (iosChunks[index] <= 0) return;
      iosWorkItems.push({
        taskId: task.id,
        assignee,
        remainingHours: iosChunks[index],
        readyAt: mobileReadyAt,
        poPriority: task.poPriority,
        orderIndex,
      });
    });
  });

  const feBlocksByTaskId = scheduleWorkItems(feWorkItems, feAvailability, config);
  const beBlocksByTaskId = scheduleWorkItems(beWorkItems, beAvailability, config);
  const androidBlocksByTaskId = scheduleWorkItems(androidWorkItems, androidAvailability, config);
  const iosBlocksByTaskId = scheduleWorkItems(iosWorkItems, iosAvailability, config);

  const integrationByTaskId = new Map<
    string,
    {
      feBlocks: ScheduledBlock[];
      beBlocks: ScheduledBlock[];
      androidBlocks: ScheduledBlock[];
      iosBlocks: ScheduledBlock[];
      feEnd: Date | null;
      beEnd: Date | null;
      androidEnd: Date | null;
      iosEnd: Date | null;
      devEnd: Date;
      integrationStart: Date | null;
      integrationEnd: Date;
    }
  >();

  sorted.forEach((task) => {
    const remaining = remainingById.get(task.id);
    if (!remaining) return;
    const feBlocks = feBlocksByTaskId.get(task.id) ?? [];
    const beBlocks = beBlocksByTaskId.get(task.id) ?? [];
    const androidBlocks = androidBlocksByTaskId.get(task.id) ?? [];
    const iosBlocks = iosBlocksByTaskId.get(task.id) ?? [];
    const feEnd = maxEnd(feBlocks);
    const beEnd = maxEnd(beBlocks);
    const androidEnd = maxEnd(androidBlocks);
    const iosEnd = maxEnd(iosBlocks);
    const devEnd = maxOfEnds(epoch, feEnd, beEnd, androidEnd, iosEnd);
    const integrationStart = remaining.integrationHours > 0 ? devEnd : null;
    const integrationEnd = integrationStart
      ? advanceByWorkingHours(integrationStart, remaining.integrationHours, config)
      : devEnd;
    integrationByTaskId.set(task.id, {
      feBlocks,
      beBlocks,
      androidBlocks,
      iosBlocks,
      feEnd,
      beEnd,
      androidEnd,
      iosEnd,
      devEnd,
      integrationStart,
      integrationEnd,
    });
  });

  const qcWorkItems: DisciplineWorkItem[] = [];
  sorted.forEach((task) => {
    const remaining = remainingById.get(task.id);
    const integration = integrationByTaskId.get(task.id);
    if (!remaining || !integration) return;
    const orderIndex = taskOrderIndex.get(task.id) ?? Number.MAX_SAFE_INTEGER;
    const qcAssignees = qcAssigneesById.get(task.id) ?? [];
    const qcChunks = splitHours(remaining.qcHours, qcAssignees.length);
    qcAssignees.forEach((assignee, index) => {
      if (qcChunks[index] <= 0) return;
      qcWorkItems.push({
        taskId: task.id,
        assignee,
        remainingHours: qcChunks[index],
        readyAt: integration.integrationEnd,
        poPriority: task.poPriority,
        orderIndex,
      });
    });
  });

  const qcBlocksByTaskId = scheduleWorkItems(qcWorkItems, qcAvailability, config);
  const scheduledTasks: ScheduledTask[] = [];

  sorted.forEach((task) => {
    if (isExcludedFromSchedule(task.status)) {
      scheduledTasks.push({
        id: task.id,
        storyName: task.storyName,
        storyLink: task.storyLink,
        poPriority: task.poPriority,
        status: task.status,
        feBlocks: [],
        beBlocks: [],
        androidBlocks: [],
        iosBlocks: [],
        feStart: null,
        feEnd: null,
        beStart: null,
        beEnd: null,
        androidStart: null,
        androidEnd: null,
        iosStart: null,
        iosEnd: null,
        devEnd: null,
        integrationStart: null,
        integrationEnd: null,
        qcBlocks: [],
        qcStart: null,
        qcEnd: null,
        bufferStart: null,
        bufferEnd: null,
        uatReleaseDate: null,
        productionReleaseDate: null,
        releaseDate: null,
        isThursdayRelease: false,
        thursdayReleaseScope: "none",
        isOverflow: false,
        releaseGroup: normalizeReleaseGroup(taskMetaById.get(task.id)?.releaseGroup),
      });
      return;
    }

    const remaining = remainingById.get(task.id) ?? {
      feHours: 0,
      beHours: 0,
      androidHours: 0,
      iosHours: 0,
      integrationHours: 0,
      qcHours: 0,
      bufferHours: 0,
    };
    const integration = integrationByTaskId.get(task.id);
    const feBlocks = integration?.feBlocks ?? [];
    const beBlocks = integration?.beBlocks ?? [];
    const androidBlocks = integration?.androidBlocks ?? [];
    const iosBlocks = integration?.iosBlocks ?? [];
    const feEnd = integration?.feEnd ?? null;
    const beEnd = integration?.beEnd ?? null;
    const androidEnd = integration?.androidEnd ?? null;
    const iosEnd = integration?.iosEnd ?? null;
    const devEnd = integration?.devEnd ?? new Date(epoch);
    const integrationStart = integration?.integrationStart ?? null;
    const integrationEnd = integrationStart ? integration?.integrationEnd ?? null : null;
    const qcBlocks = qcBlocksByTaskId.get(task.id) ?? [];
    const qcEnd = maxEnd(qcBlocks);
    const { bufferStart, bufferEnd } = resolveBufferWindow(qcEnd, remaining.bufferHours, config);
    const noReleaseDates = hasNoComputedReleaseDates(task.status);
    const uatReleaseDate =
      noReleaseDates || bufferEnd == null ? null : resolveUatReleaseDate(bufferEnd, config);
    const productionReleaseDate = uatReleaseDate ? getProductionReleaseDateFrom(uatReleaseDate, config) : null;
    const thursdayReleaseScope = resolveThursdayReleaseScope(uatReleaseDate, productionReleaseDate, config);

    scheduledTasks.push({
      id: task.id,
      storyName: task.storyName,
      storyLink: task.storyLink,
      poPriority: task.poPriority,
      status: task.status,
      feBlocks,
      beBlocks,
      androidBlocks,
      iosBlocks,
      feStart: minStart(feBlocks),
      feEnd,
      beStart: minStart(beBlocks),
      beEnd,
      androidStart: minStart(androidBlocks),
      androidEnd,
      iosStart: minStart(iosBlocks),
      iosEnd,
      devEnd,
      integrationStart,
      integrationEnd,
      qcBlocks,
      qcStart: minStart(qcBlocks),
      qcEnd,
      bufferStart,
      bufferEnd,
      uatReleaseDate,
      productionReleaseDate,
      releaseDate: uatReleaseDate,
      isThursdayRelease: thursdayReleaseScope !== "none",
      thursdayReleaseScope,
      isOverflow: uatReleaseDate ? uatReleaseDate > sprintEndDate : false,
      releaseGroup: normalizeReleaseGroup(taskMetaById.get(task.id)?.releaseGroup),
    });
  });

  return {
    tasks: alignReleaseGroups(tasks, scheduledTasks, config, sprintEndDate),
    sprintEndDate,
  };
};
