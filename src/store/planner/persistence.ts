/** Rebuilds the derived state after the persisted board is read back from localStorage. */
import { mergePlannerMetaPatch } from "@/lib/planner/plannerMeta";
import { normalizeConfig, normalizeResourceCapacities, normalizeTask } from "./normalize";
import { buildState, finalizePlannerBuild } from "./build";
import type { PlannerState } from "./types";

export type PersistedSlice = Pick<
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

/** Stamp a local edit, so a server load does not overwrite it before it is saved. */
export const touchMutation = (): { lastLocalMutationAt: string } => ({
  lastLocalMutationAt: new Date().toISOString(),
});

/** Merge what localStorage kept with freshly computed schedule and meta. */
export const mergePersistedWithDerived = (persistedState: unknown, currentState: PlannerState): PlannerState => {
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
