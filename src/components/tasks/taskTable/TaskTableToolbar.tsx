"use client";

/** Task table toolbar: search, filters, sort and menus, rendered by TaskTable. */

import { Fragment } from "react";
import { type JiraSprintFilter } from "@/lib/tracker/shared";
import {
  type DashboardSortMode,
} from "@/lib/planner/dashboardTaskOrder";
import {
  type OwnerBucket,
} from "@/lib/planner/ownerPeopleFilter";
import {
  type Task,
} from "@/lib/scheduler/types";
import type { BulkAssigneesReason } from "@/components/tasks/BulkAssigneesModal";


import {
  toolbarTriggerClass,
} from "./helpers";
import {
  ToolbarMenuChevron,
} from "./parts";
import {
  KindFilterPanel,
  OwnerFilterPanel,
  SortMenuPanel,
  SprintFilterPanel,
  StatusFilterPanel,
  TasksMenuPanel,
  TypeFilterPanel,
} from "./toolbarMenus";

import type { Dispatch, RefObject, SetStateAction } from "react";
import type { OwnerPeopleGroup } from "@/lib/planner/ownerPeopleFilter";



/** What TaskTableToolbar reads from the task table. */
export type TaskTableToolbarContext = {
  boardSearch: string;
  setBoardSearch: Dispatch<SetStateAction<string>>;
  totalStoryCount: number;
  visibleStoryCount: number;
  sprintFilterRef: RefObject<HTMLDivElement | null>;
  isSprintFilterOpen: boolean;
  jiraSprintFilter: JiraSprintFilter;
  closeOtherFilterMenus: (keep: "sort" | "type" | "status" | "sprint" | "owner" | "kind") => void;
  setIsSprintFilterOpen: Dispatch<SetStateAction<boolean>>;
  jiraSprintFilterSummary: "Open" | "None" | "All";
  setJiraSprintFilter: Dispatch<SetStateAction<JiraSprintFilter>>;
  statusFilterRef: RefObject<HTMLDivElement | null>;
  isStatusFilterOpen: boolean;
  isStatusFilterCustom: boolean;
  setIsStatusFilterOpen: Dispatch<SetStateAction<boolean>>;
  visibleStatuses: string[];
  statusFilterOptions: string[];
  defaultVisibleStatusOptions: string[];
  toggleVisibleStatus: (status: string) => void;
  setVisibleStatuses: Dispatch<SetStateAction<string[]>>;
  typeFilterRef: RefObject<HTMLDivElement | null>;
  typeFilterOpen: boolean;
  isTypeFilterCustom: boolean;
  setTypeFilterOpen: Dispatch<SetStateAction<boolean>>;
  typeFilter: string[];
  typeFilterOptions: string[];
  setTypeFilter: Dispatch<SetStateAction<string[]>>;
  ownerFilterRef: RefObject<HTMLDivElement | null>;
  ownerFilterOpen: boolean;
  ownerBuckets: OwnerBucket[];
  ownerFilterHint: string;
  setOwnerFilterOpen: Dispatch<SetStateAction<boolean>>;
  ownerFilterSummary: string;
  clearOwnerFilter: () => void;
  toggleOwnerBucket: (bucket: OwnerBucket) => void;
  teamPeopleGroups: OwnerPeopleGroup[];
  pmPeopleGroups: OwnerPeopleGroup[];
  pickedTeamPeople: string[];
  pickedPmPeople: string[];
  clearScopePeople: (bucket: "team" | "pm") => void;
  toggleOwnerPerson: (name: string) => void;
  kindFilterRef: RefObject<HTMLDivElement | null>;
  kindFilterOpen: boolean;
  kindFilterSummary: "" | "Stories" | "Standalone";
  setKindFilterOpen: Dispatch<SetStateAction<boolean>>;
  kindFilter: "all" | "stories" | "standalone";
  setKindFilter: Dispatch<SetStateAction<"all" | "stories" | "standalone">>;
  needsPushCount: number;
  needsPushOnly: boolean;
  needsPushFilterActive: boolean;
  needsPushToolbarHint: string;
  toggleUnpushedFilter: () => void;
  /** Open stories with no update for 5+ working days. */
  staleUpdatesCount: number;
  staleUpdatesOnly: boolean;
  toggleStaleUpdatesFilter: () => void;
  sortMenuRef: RefObject<HTMLDivElement | null>;
  isSortMenuOpen: boolean;
  dashboardSort: DashboardSortMode;
  setIsSortMenuOpen: Dispatch<SetStateAction<boolean>>;
  setDashboardSort: Dispatch<SetStateAction<DashboardSortMode>>;
  setUnpushedOrder: Dispatch<SetStateAction<string[] | null>>;
  canManageSprintLifecycle: boolean;
  pendingMarkProgressIds: Set<string>;
  isMarkingProgress: boolean;
  jiraSyncInProgress: boolean;
  markProgressHoverHint: string;
  setTasksMenuOpen: Dispatch<SetStateAction<boolean>>;
  setMarkProgressOpen: Dispatch<SetStateAction<boolean>>;
  tasksMenuRef: RefObject<HTMLDivElement | null>;
  tasksMenuOpen: boolean;
  isEditor: boolean;
  handleAddTask: () => void;
  setIsBulkAddOpen: Dispatch<SetStateAction<boolean>>;
  orderedTasks: Task[];
  visibleSelectedCount: number;
  selectedTasks: Task[];
  openBulkAssignees: (taskIds: string[], reason: BulkAssigneesReason) => void;
  setZeroHourOpen: Dispatch<SetStateAction<boolean>>;
};

/** The bar above the task table: search, filters, sort, counts and the Actions and Tasks menus. */
export function TaskTableToolbar({ ctx }: { ctx: TaskTableToolbarContext }) {
  const {
    boardSearch,
    setBoardSearch,
    totalStoryCount,
    visibleStoryCount,
    sprintFilterRef,
    isSprintFilterOpen,
    jiraSprintFilter,
    closeOtherFilterMenus,
    setIsSprintFilterOpen,
    jiraSprintFilterSummary,
    setJiraSprintFilter,
    statusFilterRef,
    isStatusFilterOpen,
    isStatusFilterCustom,
    setIsStatusFilterOpen,
    visibleStatuses,
    statusFilterOptions,
    defaultVisibleStatusOptions,
    toggleVisibleStatus,
    setVisibleStatuses,
    typeFilterRef,
    typeFilterOpen,
    isTypeFilterCustom,
    setTypeFilterOpen,
    typeFilter,
    typeFilterOptions,
    setTypeFilter,
    ownerFilterRef,
    ownerFilterOpen,
    ownerBuckets,
    ownerFilterHint,
    setOwnerFilterOpen,
    ownerFilterSummary,
    clearOwnerFilter,
    toggleOwnerBucket,
    teamPeopleGroups,
    pmPeopleGroups,
    pickedTeamPeople,
    pickedPmPeople,
    clearScopePeople,
    toggleOwnerPerson,
    kindFilterRef,
    kindFilterOpen,
    kindFilterSummary,
    setKindFilterOpen,
    kindFilter,
    setKindFilter,
    needsPushCount,
    needsPushOnly,
    needsPushFilterActive,
    needsPushToolbarHint,
    toggleUnpushedFilter,
    staleUpdatesCount,
    staleUpdatesOnly,
    toggleStaleUpdatesFilter,
    sortMenuRef,
    isSortMenuOpen,
    dashboardSort,
    setIsSortMenuOpen,
    setDashboardSort,
    setUnpushedOrder,
    canManageSprintLifecycle,
    pendingMarkProgressIds,
    isMarkingProgress,
    jiraSyncInProgress,
    markProgressHoverHint,
    setTasksMenuOpen,
    setMarkProgressOpen,
    tasksMenuRef,
    tasksMenuOpen,
    isEditor,
    handleAddTask,
    setIsBulkAddOpen,
    orderedTasks,
    visibleSelectedCount,
    selectedTasks,
    openBulkAssignees,
    setZeroHourOpen,
  } = ctx;
  return (
    <>
  <div className="flex shrink-0 flex-nowrap items-center gap-2">
    <h2 className="text-lg font-semibold text-slate-900">Tasks</h2>
    <search className="toolbar-search">
      <svg className="toolbar-search-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <circle cx="8.5" cy="8.5" r="5.5" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12.5 12.5L17 17" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <input
        type="search"
        value={boardSearch}
        placeholder="Search group or story number"
        aria-label="Search by group or story number"
        title="Search by release group or Jira story number. Other filters pause until this is cleared."
        className="toolbar-search-input"
        onChange={(event) => setBoardSearch(event.target.value)}
      />
      {boardSearch ? (
        <button
          type="button"
          className="toolbar-search-clear"
          title="Clear search"
          aria-label="Clear search"
          onClick={() => setBoardSearch("")}
        >
          ×
        </button>
      ) : null}
    </search>
    <span className="ml-auto text-sm font-semibold text-slate-700">
      Stories: <span className="tabular-nums">{totalStoryCount}</span> total
      {visibleStoryCount !== totalStoryCount ? (
        <span className="ml-2 font-normal text-slate-500">
          · <span className="font-medium tabular-nums text-slate-800">{visibleStoryCount}</span> shown
        </span>
      ) : null}
    </span>
  </div>
  <div className="flex shrink-0 flex-col gap-2">
    <div className="task-table-toolbar">
      <div className="task-table-toolbar-filters">
        <span className="task-table-toolbar-group-label">Filters</span>
        <div className="relative" ref={sprintFilterRef}>
          <button
            type="button"
            className={toolbarTriggerClass(isSprintFilterOpen || jiraSprintFilter !== "open")}
            aria-expanded={isSprintFilterOpen}
            aria-haspopup="listbox"
            title="Filter by the Jira sprint on the ticket. This is not the board's next-sprint flag."
            onClick={() => {
              if (!isSprintFilterOpen) closeOtherFilterMenus("sprint");
              setIsSprintFilterOpen((current) => !current);
            }}
          >
            <span>Sprint</span>
            <ToolbarMenuChevron open={isSprintFilterOpen} />
            <span className="toolbar-strip-btn-value">{jiraSprintFilterSummary}</span>
          </button>
          {isSprintFilterOpen ? (
            <SprintFilterPanel
              jiraSprintFilter={jiraSprintFilter}
              setJiraSprintFilter={setJiraSprintFilter}
              setIsSprintFilterOpen={setIsSprintFilterOpen}
            />
          ) : null}
        </div>
        <div className="relative" ref={statusFilterRef}>
          <button
            type="button"
            className={toolbarTriggerClass(isStatusFilterOpen || isStatusFilterCustom)}
            aria-expanded={isStatusFilterOpen}
            aria-haspopup="true"
            title="Choose which statuses to show in the table"
            onClick={() => {
              if (!isStatusFilterOpen) closeOtherFilterMenus("status");
              setIsStatusFilterOpen((current) => !current);
            }}
          >
            <span>Status</span>
            <ToolbarMenuChevron open={isStatusFilterOpen} />
            <span className="toolbar-strip-btn-value min-w-10 tabular-nums">
              {visibleStatuses.length}/{statusFilterOptions.length}
            </span>
          </button>
          {isStatusFilterOpen ? (
            <StatusFilterPanel
              visibleStatuses={visibleStatuses}
              statusFilterOptions={statusFilterOptions}
              defaultVisibleStatusOptions={defaultVisibleStatusOptions}
              toggleVisibleStatus={toggleVisibleStatus}
              setVisibleStatuses={setVisibleStatuses}
              setIsStatusFilterOpen={setIsStatusFilterOpen}
            />
          ) : null}
        </div>
        <div className="relative" ref={typeFilterRef}>
          <button
            type="button"
            className={toolbarTriggerClass(typeFilterOpen || isTypeFilterCustom)}
            aria-expanded={typeFilterOpen}
            title="Choose which Jira issue types to show"
            onClick={() => {
              if (!typeFilterOpen) closeOtherFilterMenus("type");
              setTypeFilterOpen((value) => !value);
            }}
          >
            <span>Type</span>
            <ToolbarMenuChevron open={typeFilterOpen} />
            <span className="toolbar-strip-btn-value min-w-10 tabular-nums">
              {typeFilter.length}/{typeFilterOptions.length}
            </span>
          </button>
          {typeFilterOpen ? (
            <TypeFilterPanel
              typeFilter={typeFilter}
              typeFilterOptions={typeFilterOptions}
              setTypeFilter={setTypeFilter}
              setTypeFilterOpen={setTypeFilterOpen}
            />
          ) : null}
        </div>
        <div className="relative" ref={ownerFilterRef}>
          <button
            type="button"
            className={toolbarTriggerClass(ownerFilterOpen || ownerBuckets.length > 0)}
            aria-expanded={ownerFilterOpen}
            aria-haspopup="true"
            title={ownerFilterHint}
            onClick={() => {
              if (!ownerFilterOpen) closeOtherFilterMenus("owner");
              setOwnerFilterOpen((value) => !value);
            }}
          >
            <span>Owner</span>
            <ToolbarMenuChevron open={ownerFilterOpen} />
            <span className="toolbar-strip-btn-value">{ownerFilterSummary || "All"}</span>
          </button>
          {ownerFilterOpen ? (
            <OwnerFilterPanel
              ownerBuckets={ownerBuckets}
              clearOwnerFilter={clearOwnerFilter}
              toggleOwnerBucket={toggleOwnerBucket}
              teamPeopleGroups={teamPeopleGroups}
              pmPeopleGroups={pmPeopleGroups}
              pickedTeamPeople={pickedTeamPeople}
              pickedPmPeople={pickedPmPeople}
              clearScopePeople={clearScopePeople}
              toggleOwnerPerson={toggleOwnerPerson}
              setOwnerFilterOpen={setOwnerFilterOpen}
            />
          ) : null}
        </div>
        <div className="relative" ref={kindFilterRef}>
          <button
            type="button"
            className={toolbarTriggerClass(kindFilterOpen || Boolean(kindFilterSummary))}
            aria-expanded={kindFilterOpen}
            aria-haspopup="true"
            title={kindFilterSummary ? `Kind: ${kindFilterSummary}` : "Filter stories vs standalone items"}
            onClick={() => {
              if (!kindFilterOpen) closeOtherFilterMenus("kind");
              setKindFilterOpen((value) => !value);
            }}
          >
            <span>Kind</span>
            <ToolbarMenuChevron open={kindFilterOpen} />
            <span className="toolbar-strip-btn-value">{kindFilterSummary || "All"}</span>
          </button>
          {kindFilterOpen ? (
            <KindFilterPanel
              kindFilter={kindFilter}
              setKindFilter={setKindFilter}
              setKindFilterOpen={setKindFilterOpen}
            />
          ) : null}
        </div>
        {needsPushCount > 0 || needsPushOnly ? (
          <button
            type="button"
            className={toolbarTriggerClass(needsPushFilterActive, "toolbar-strip-btn-needs-push")}
            aria-pressed={needsPushFilterActive}
            title={needsPushToolbarHint}
            onClick={toggleUnpushedFilter}
          >
            <span className="needs-push-dot" aria-hidden />
            <span>Unpushed ({needsPushCount})</span>
          </button>
        ) : null}
        {staleUpdatesCount > 0 || staleUpdatesOnly ? (
          <button
            type="button"
            className={toolbarTriggerClass(staleUpdatesOnly)}
            aria-pressed={staleUpdatesOnly}
            title={
              staleUpdatesOnly
                ? "Showing open stories with no update for 5 or more working days. Click to go back to the usual filters."
                : "Show only open stories with no update for 5 or more working days (stories that never had an update are left out)"
            }
            onClick={toggleStaleUpdatesFilter}
          >
            <span>⚠ No update ({staleUpdatesCount})</span>
          </button>
        ) : null}
      </div>
      <div className="task-table-toolbar-sort">
        <div className="task-table-toolbar-divider" aria-hidden />
        <span className="task-table-toolbar-group-label">Sorting</span>
        <div className="relative shrink-0" ref={sortMenuRef}>
        <button
          type="button"
          className={toolbarTriggerClass(isSortMenuOpen || dashboardSort !== "default")}
          aria-expanded={isSortMenuOpen}
          aria-haspopup="listbox"
          title="Sort the visible stories"
          onClick={() => {
            if (!isSortMenuOpen) closeOtherFilterMenus("sort");
            setIsSortMenuOpen((current) => !current);
          }}
        >
          <span>Sort</span>
          <ToolbarMenuChevron open={isSortMenuOpen} />
          <span className="toolbar-strip-btn-value">
            {dashboardSort === "status"
              ? "Status"
              : dashboardSort === "release"
                ? "Release"
                : dashboardSort === "order"
                  ? "Order"
                  : dashboardSort === "lastUpdate"
                    ? "Last update"
                    : "Default"}
          </span>
        </button>
        {isSortMenuOpen ? (
          <SortMenuPanel
            dashboardSort={dashboardSort}
            setDashboardSort={setDashboardSort}
            setUnpushedOrder={setUnpushedOrder}
            setIsSortMenuOpen={setIsSortMenuOpen}
          />
        ) : null}
        </div>
        <div className="task-table-toolbar-divider" aria-hidden />
      </div>
      <div className="task-table-toolbar-actions">
        <span className="task-table-toolbar-group-label">Actions</span>
        {canManageSprintLifecycle ? (
          <button
            type="button"
            className={toolbarTriggerClass(
              false,
              pendingMarkProgressIds.size > 0 ? "toolbar-strip-btn-needs-progress" : "",
            )}
            disabled={isMarkingProgress || jiraSyncInProgress}
            aria-busy={isMarkingProgress}
            title={markProgressHoverHint}
            onClick={() => {
              setTasksMenuOpen(false);
              setMarkProgressOpen(true);
            }}
          >
            <span>{isMarkingProgress ? "Marking…" : "Mark Progress Now"}</span>
            {!isMarkingProgress && pendingMarkProgressIds.size > 0 ? (
              <span className="toolbar-strip-btn-badge">{pendingMarkProgressIds.size}</span>
            ) : null}
          </button>
        ) : null}
        <div className="relative" ref={tasksMenuRef}>
          <button
            type="button"
            className={toolbarTriggerClass(tasksMenuOpen)}
            aria-expanded={tasksMenuOpen}
            aria-haspopup="menu"
            title="Add one task or paste several"
            onClick={() => {
              setIsSprintFilterOpen(false);
              setIsStatusFilterOpen(false);
              setTypeFilterOpen(false);
              setOwnerFilterOpen(false);
              setKindFilterOpen(false);
              setIsSortMenuOpen(false);
              setTasksMenuOpen((value) => !value);
            }}
          >
            <span>Tasks</span>
            <ToolbarMenuChevron open={tasksMenuOpen} />
          </button>
          {tasksMenuOpen ? (
            <TasksMenuPanel
              isEditor={isEditor}
              handleAddTask={handleAddTask}
              setTasksMenuOpen={setTasksMenuOpen}
              setIsBulkAddOpen={setIsBulkAddOpen}
              orderedTasks={orderedTasks}
              visibleSelectedCount={visibleSelectedCount}
              selectedTasks={selectedTasks}
              openBulkAssignees={openBulkAssignees}
              setZeroHourOpen={setZeroHourOpen}
            />
          ) : null}
        </div>
      </div>
    </div>
  </div>
    </>
  );
}
