"use client";

/**
 * Main planner store (Zustand): board tasks, people, sprint settings and the computed schedule.
 * Saved to localStorage in the browser.
 */
import { nextKnownBoardVersion } from "@/lib/planner/boardVersionRule";
import { create } from "zustand";
import {
  SPRINT_SETTINGS_DEFAULTS,
  withSharedSprintSettings,
} from "@/lib/scheduler/sharedSprintSettings";
import { withFullSprintCapacity } from "@/lib/planner/sprintCapacity";
import { createJSONStorage, persist } from "zustand/middleware";
import { createThrottledStorage } from "./throttledStorage";
import { parseCalendarDate, todayDateKey, totalWorkingHoursForSprint } from "@/lib/scheduler/calendar";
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
} from "@/lib/planner/pendingMarkProgress";
import { markProgressTaskIds } from "@/lib/planner/markProgressScope";
import { markSubtasksDone } from "@/lib/tracker/shared";
import { startSprintOnServer } from "@/lib/history/client";
import type { BulkPasteRow } from "@/lib/planner/bulkTaskPaste";
import { isTechnicalTaskIssueType } from "@/lib/planner/taskIssueFilters";
import {
  filterDraftsSkippingExistingStoryLinks,
} from "@/lib/planner/storyLinkIdentity";
import {
  activeSprintTasks,
  buildCarryOverTasks,
  compactPrioritiesAfterRelease,
  enforceUniquePoPriorities,
} from "./taskRules";
import {
  type Config,
  type Resource,
  type Task,
  type TaskWorkflowStatus,
} from "@/lib/scheduler/types";
import {
  DEFAULT_JIRA_STORY_STATUSES,
  isReleasedTaskStatus,
} from "@/lib/scheduler/taskStatus";
import {
  mergeIncomingTasksWithCurrent,
  shouldSkipIncomingPlannerSnapshot,
} from "./replanMerge";
import type { PlannerState } from "./planner/types";
import { createDefaultConfig, emptyTask } from "./planner/defaults";
import {
  coerceJiraBaselineToRoster,
  normalizeConfig,
  normalizeResourceCapacities,
  normalizeTask,
} from "./planner/normalize";
import {
  buildState,
  ensureEstimatedBaseline,
  finalizePlannerBuild,
  patchRequiresReschedule,
  seedCurScheduleFreeze,
  type BuildPlannerOptions,
} from "./planner/build";
import { mergePersistedWithDerived, touchMutation } from "./planner/persistence";

export { activeSprintTasks } from "./taskRules";
export type { ServerPlannerSnapshot } from "./planner/types";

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
