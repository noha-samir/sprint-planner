/** Planner store slice: people actions. */

import { totalWorkingHoursForSprint } from "@/lib/scheduler/calendar";
import {
  markTaskIdsNeedRemark,
} from "@/lib/planner/pendingMarkProgress";
import {
  activeSprintTasks,
} from "../taskRules";
import {
  type Resource,
} from "@/lib/scheduler/types";
import type { PlannerState } from "./types";
import { touchMutation } from "./persistence";

import type { StoreApi } from "zustand";
import type { BuildWithPlannerMeta } from "./build";

/** People actions: add, map, merge, update, remove, rename from Jira, nicknames and the people schedule. */
export const createResourceActions = (
  set: StoreApi<PlannerState>["setState"],
  get: StoreApi<PlannerState>["getState"],
  buildWithPlannerMeta: BuildWithPlannerMeta,
): Pick<PlannerState, "addResource" | "addMappedResource" | "mergeServerResources" | "updateResource" | "removeResource" | "applyJiraResourceRenames" | "clearResourceNicknames" | "applyPeopleSchedule"> => ({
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
});
