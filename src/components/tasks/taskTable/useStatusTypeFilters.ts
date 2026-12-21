/** Dashboard Status and Type filters: which statuses and issue types are shown, kept in step with the board. */
import { useMemo, useState } from "react";
import { buildIssueTypeFilterOptions } from "@/lib/planner/taskIssueFilters";
import type { Task } from "@/lib/scheduler/types";
import { useBoardSettings } from "@/lib/settings/boardSettingsClient";
import {
  buildStatusFilterOptions,
  defaultVisibleStatusFilter,
  isHiddenByDefaultStatusFilter,
} from "@/lib/scheduler/taskStatus";
import { defaultVisibleStatuses } from "./helpers";

/**
 * Status and Type filter state. The saved status list resets the status filter to its default; statuses and
 * types that appear on the board later are added to the filter (unless it was cleared).
 * @param tasks - Stories on the board.
 */
export const useStatusTypeFilters = (tasks: Task[]) => {
  const [visibleStatuses, setVisibleStatuses] = useState<string[]>(defaultVisibleStatuses);
  const { storyStatuses } = useBoardSettings();
  const statusNames = useMemo(() => storyStatuses.map((status) => status.name), [storyStatuses]);
  // The saved status list arrived or changed: start from its default filter (during render, not in an effect).
  const [statusCatalogSeen, setStatusCatalogSeen] = useState(storyStatuses);
  if (statusCatalogSeen !== storyStatuses) {
    setStatusCatalogSeen(storyStatuses);
    setVisibleStatuses(defaultVisibleStatusFilter(storyStatuses.map((status) => status.name)));
  }
  const [typeFilter, setTypeFilter] = useState<string[]>(() => buildIssueTypeFilterOptions([]));

  const statusFilterOptions = useMemo(
    () => buildStatusFilterOptions(statusNames, tasks.map((task) => task.status)),
    [statusNames, tasks],
  );
  const defaultVisibleStatusOptions = useMemo(
    () => defaultVisibleStatusFilter(statusFilterOptions),
    [statusFilterOptions],
  );
  const typeFilterOptions = useMemo(
    () => buildIssueTypeFilterOptions(tasks.map((task) => task.issueType)),
    [tasks],
  );

  // Include unknown Jira statuses from tasks so they are not permanently hidden
  // (adjusted during render when the options change, not in an effect).
  const [statusOptionsSeen, setStatusOptionsSeen] = useState<typeof statusFilterOptions | null>(null);
  if (statusOptionsSeen !== statusFilterOptions) {
    setStatusOptionsSeen(statusFilterOptions);
    setVisibleStatuses((current) => {
      if (current.length === 0) {
        return current;
      }
      const currentKeys = new Set(current.map((status) => status.trim().toLowerCase()));
      const knownKeys = new Set(statusNames.map((status) => status.trim().toLowerCase()));
      const toAdd = statusFilterOptions.filter((status) => {
        const key = status.trim().toLowerCase();
        if (currentKeys.has(key) || knownKeys.has(key)) {
          return false;
        }
        return !isHiddenByDefaultStatusFilter(status);
      });
      return toAdd.length === 0 ? current : [...current, ...toAdd];
    });
  }

  // Keep newly seen issue types selected when the filter is not cleared (adjusted during render).
  const [typeOptionsSeen, setTypeOptionsSeen] = useState<typeof typeFilterOptions | null>(null);
  if (typeOptionsSeen !== typeFilterOptions) {
    setTypeOptionsSeen(typeFilterOptions);
    setTypeFilter((current) => {
      if (current.length === 0) {
        return current;
      }
      const currentKeys = new Set(current.map((type) => type.trim().toLowerCase()));
      const toAdd = typeFilterOptions.filter((type) => !currentKeys.has(type.trim().toLowerCase()));
      return toAdd.length === 0 ? current : [...current, ...toAdd];
    });
  }

  const isTypeFilterCustom = useMemo(() => {
    if (typeFilter.length !== typeFilterOptions.length) return true;
    const selectedKeys = new Set(typeFilter.map((type) => type.trim().toLowerCase()));
    return typeFilterOptions.some((type) => !selectedKeys.has(type.trim().toLowerCase()));
  }, [typeFilter, typeFilterOptions]);

  const isStatusFilterCustom = useMemo(() => {
    if (visibleStatuses.length !== defaultVisibleStatusOptions.length) return true;
    const visibleKeys = new Set(visibleStatuses.map((status) => status.trim().toLowerCase()));
    return !defaultVisibleStatusOptions.every((status) => visibleKeys.has(status.trim().toLowerCase()));
  }, [visibleStatuses, defaultVisibleStatusOptions]);

  const toggleVisibleStatus = (status: string) => {
    setVisibleStatuses((current) => {
      if (current.includes(status)) {
        return current.filter((item) => item !== status);
      }
      return [...current, status];
    });
  };

  /**
   * Keep a status the user just chose in the filter, so that story stays on the dashboard.
   * Production stays off, matching the default filter.
   */
  const revealStatusInFilter = (status: string) => {
    const key = status.trim().toLowerCase();
    if (!key || key === "production" || key === "released") return;
    setVisibleStatuses((current) => {
      if (current.some((item) => item.trim().toLowerCase() === key)) return current;
      const known = statusFilterOptions.find((item) => item.trim().toLowerCase() === key) ?? status;
      return [...current, known];
    });
  };

  return {
    visibleStatuses,
    setVisibleStatuses,
    statusNames,
    typeFilter,
    setTypeFilter,
    statusFilterOptions,
    defaultVisibleStatusOptions,
    typeFilterOptions,
    isTypeFilterCustom,
    isStatusFilterCustom,
    toggleVisibleStatus,
    revealStatusInFilter,
  };
};
