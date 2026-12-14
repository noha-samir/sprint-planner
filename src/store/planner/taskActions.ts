/** Planner store slice: task actions. */

import { appendTaskIdsToDashboardOrder } from "@/lib/planner/dashboardTaskOrder";
import {
  applyPlannerMetaForTaskPatch,
  filterTaskPatchToActualChanges,
  markTaskIdsNeedRemark,
  removeTaskIdFromNeedRemark,
} from "@/lib/planner/pendingMarkProgress";
import { markSubtasksDone } from "@/lib/tracker/shared";
import type { BulkPasteRow } from "@/lib/planner/bulkTaskPaste";
import { isTechnicalTaskIssueType } from "@/lib/planner/taskIssueFilters";
import {
  filterDraftsSkippingExistingStoryLinks,
} from "@/lib/planner/storyLinkIdentity";
import {
  activeSprintTasks,
  compactPrioritiesAfterRelease,
  enforceUniquePoPriorities,
} from "../taskRules";
import {
  type Task,
} from "@/lib/scheduler/types";
import {
  isReleasedTaskStatus,
} from "@/lib/scheduler/taskStatus";
import type { PlannerState } from "./types";
import { emptyTask } from "./defaults";
import {
  coerceJiraBaselineToRoster,
  normalizeTask,
} from "./normalize";
import {
  patchRequiresReschedule,
  seedCurScheduleFreeze,
} from "./build";
import { touchMutation } from "./persistence";

import type { StoreApi } from "zustand";
import type { BuildWithPlannerMeta } from "./build";

/** Task actions: add (one or many), update, apply patches and remove. */
export const createTaskActions = (
  set: StoreApi<PlannerState>["setState"],
  get: StoreApi<PlannerState>["getState"],
  buildWithPlannerMeta: BuildWithPlannerMeta,
): Pick<PlannerState, "addTask" | "addTasks" | "updateTask" | "applyTaskPatches" | "updateTasks" | "removeTask"> => ({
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
});
