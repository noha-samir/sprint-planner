"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { useSquadPeople } from "@/components/resources/useSquadPeople";
import { useCapacitySettingsState } from "@/lib/capacity/capacitySettingsClient";
import {
  getCapacityJiraState,
  loadCapacityJira,
  refreshCapacityJiraFromJira,
  subscribeCapacityJira,
} from "@/lib/capacity/capacityJiraClient";
import { plannerHoursByPerson } from "@/lib/capacity/plannerHours";
import { buildSquadCapacity, capacitySprintFromConfig } from "@/lib/capacity/squadCapacity";
import { usePlannerStore } from "@/store/usePlannerStore";

/**
 * The open squad's capacity numbers (the Capacity page's rows and totals), shared by every view that shows them.
 * Loads the saved Jira hours once; reads Jira only on the first visit of a squad that was never read, or on refresh.
 */
export const useSquadCapacity = () => {
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const config = usePlannerStore((state) => state.config);
  const tasks = usePlannerStore((state) => state.tasks);
  const peopleBody = useSquadPeople();
  const { settings, error: settingsError } = useCapacitySettingsState();
  const jira = useSyncExternalStore(
    subscribeCapacityJira,
    () => getCapacityJiraState(activeSquadId),
    () => getCapacityJiraState(null),
  );

  const hasHydrated = usePlannerStore((state) => state.hasHydrated);
  // Only the loaded sprint's start (not the default before the board loads) decides whether a saved read is stale.
  const sprintStart = hasHydrated ? config.sprintStartDate : null;
  useEffect(() => {
    if (activeSquadId) void loadCapacityJira(activeSquadId, false, sprintStart);
  }, [activeSquadId, sprintStart]);

  const refresh = useCallback(async () => {
    if (activeSquadId) await refreshCapacityJiraFromJira(activeSquadId);
  }, [activeSquadId]);

  const sprint = useMemo(() => capacitySprintFromConfig(config), [config]);
  const body = jira.squadId === activeSquadId ? jira.body : null;
  // Planner estimates for stories Jira does not count yet (all stories before the first Jira read).
  const planner = useMemo(
    () => plannerHoursByPerson(tasks, body?.hours ? { storyKeys: body.hours.storyKeys ?? null } : null),
    [tasks, body],
  );
  const capacity = useMemo(() => {
    if (!peopleBody || !settings) return null;
    return buildSquadCapacity(
      sprint,
      peopleBody.people,
      settings.reservedActivities,
      body?.hours?.hoursByAccount ?? {},
      body?.lent ?? [],
      planner,
    );
  }, [sprint, peopleBody, settings, body, planner]);
  // Reserved activities that fall on each person's 1-1 day (the Capacity page lists the days only when there are some).
  const oneToOneActivityNames = useMemo(
    () => (settings?.reservedActivities ?? []).filter((activity) => activity.when === "personDay").map((activity) => activity.name),
    [settings],
  );

  return {
    activeSquadId,
    config,
    peopleBody,
    sprint,
    capacity,
    oneToOneActivityNames,
    jira: body,
    jiraError: jira.squadId === activeSquadId ? jira.error : null,
    refreshing: jira.squadId === activeSquadId && jira.refreshing,
    refresh,
    settingsError,
  };
};
