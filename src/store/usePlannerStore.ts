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
import { parseCalendarDate, todayDateKey } from "@/lib/scheduler/calendar";
import { buildDashboardTaskOrder } from "@/lib/planner/dashboardTaskOrder";
import {
  defaultPlannerMeta,
  mergePlannerMetaPatch,
  PLANNER_META_RULES_VERSION,
  type PlannerMeta,
} from "@/lib/planner/plannerMeta";
import {
  clearTaskIdsFromNeedRemark,
  markTaskIdsNeedRemark,
} from "@/lib/planner/pendingMarkProgress";
import { markProgressTaskIds } from "@/lib/planner/markProgressScope";
import { startSprintOnServer } from "@/lib/history/client";
import {
  activeSprintTasks,
  buildCarryOverTasks,
} from "./taskRules";
import {
  type Config,
  type Resource,
  type Task,
} from "@/lib/scheduler/types";
import {
  mergeIncomingTasksWithCurrent,
  shouldSkipIncomingPlannerSnapshot,
} from "./replanMerge";
import type { PlannerState } from "./planner/types";
import { createDefaultConfig } from "./planner/defaults";
import {
  normalizeConfig,
  normalizeResourceCapacities,
  normalizeTask,
} from "./planner/normalize";
import {
  buildState,
  ensureEstimatedBaseline,
  finalizePlannerBuild,
  type BuildPlannerOptions,
} from "./planner/build";
import { mergePersistedWithDerived, touchMutation } from "./planner/persistence";
import { createTaskActions } from "./planner/taskActions";
import { createResourceActions } from "./planner/resourceActions";

export { activeSprintTasks } from "./taskRules";
export type { ServerPlannerSnapshot } from "./planner/types";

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
      ...createTaskActions(set, get, buildWithPlannerMeta),
      ...createResourceActions(set, get, buildWithPlannerMeta),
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
