/** Dropdown panels of the dashboard toolbar: the filters, the sort menu and the Tasks menu. */
import type { Dispatch, SetStateAction } from "react";
import {
  SPRINT_FILTER_ALL_HINT,
  SPRINT_FILTER_NONE_HINT,
  SPRINT_FILTER_OPEN_HINT,
  SPRINT_FILTER_SUBTITLE,
  ADD_SINGULAR_HINT,
  BULK_INSERT_HINT,
  TASKS_MENU_NOTE,
  ZERO_HOUR_TICKETS_HINT,
} from "@/lib/planner/jiraTaskFlowCopy";
import type { JiraSprintFilter } from "@/lib/tracker/shared";
import type { OwnerBucket, OwnerPeopleGroup } from "@/lib/planner/ownerPeopleFilter";
import type { DashboardSortMode } from "@/lib/planner/dashboardTaskOrder";
import { statusFilterClass } from "@/lib/scheduler/taskStatus";
import type { Task } from "@/lib/scheduler/types";
import type { BulkAssigneesReason } from "@/components/tasks/BulkAssigneesModal";
import { ToolbarDropdownHeader } from "./parts";

/** Stories, standalone items, or both. */
export type KindFilter = "all" | "stories" | "standalone";

/** Jira sprint filter: open sprint, no sprint, or all. */
export function SprintFilterPanel({ jiraSprintFilter, setJiraSprintFilter, setIsSprintFilterOpen }: {
  jiraSprintFilter: JiraSprintFilter;
  setJiraSprintFilter: (value: JiraSprintFilter) => void;
  setIsSprintFilterOpen: (open: boolean) => void;
}) {
  return (
    <div className="toolbar-dropdown-shell absolute left-0 z-20 mt-2 w-[min(100vw-1.5rem,22rem)]">
      <ToolbarDropdownHeader
        title="Jira sprint"
        subtitle={SPRINT_FILTER_SUBTITLE}
      />
      <div className="space-y-1 px-2 py-2">
        {(
          [
            ["open", "Open sprint", SPRINT_FILTER_OPEN_HINT],
            ["none", "No sprint", SPRINT_FILTER_NONE_HINT],
            ["all", "All", SPRINT_FILTER_ALL_HINT],
          ] as const
        ).map(([option, label, hint]) => {
          const on = jiraSprintFilter === option;
          return (
            <button
              key={option}
              type="button"
              className={`toolbar-menu-item ${on ? "toolbar-menu-item-active" : ""}`}
              title={hint}
              onClick={() => {
                setJiraSprintFilter(option);
                setIsSprintFilterOpen(false);
              }}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Status filter: tick statuses to show, or Show all / Default / Clear. */
export function StatusFilterPanel({ visibleStatuses, statusFilterOptions, defaultVisibleStatusOptions, toggleVisibleStatus, setVisibleStatuses, setIsStatusFilterOpen }: {
  visibleStatuses: string[];
  statusFilterOptions: string[];
  defaultVisibleStatusOptions: string[];
  toggleVisibleStatus: (status: string) => void;
  setVisibleStatuses: (statuses: string[]) => void;
  setIsStatusFilterOpen: (open: boolean) => void;
}) {
  return (
    <div
      className="toolbar-dropdown-shell absolute left-0 z-20 mt-2 w-[min(100vw-1.5rem,16.5rem)]"
      aria-label="Filter tasks by status"
    >
      <ToolbarDropdownHeader
        title="Status"
        subtitle={`${visibleStatuses.length} of ${statusFilterOptions.length} statuses visible in the table.`}
      />
      <div className="max-h-[min(18rem,calc(100vh-12rem))] space-y-1 overflow-y-auto px-2 py-2">
        {statusFilterOptions.map((status) => {
          const on = visibleStatuses.some(
            (item) => item.trim().toLowerCase() === status.trim().toLowerCase(),
          );
          return (
            <label
              key={status}
              className={`flex cursor-pointer items-center gap-2.5 rounded-lg border-l-4 py-2 pl-2.5 pr-2 text-[13px] font-semibold shadow-sm transition ${statusFilterClass(status)} ${
                on ? "ring-1 ring-slate-300/90 ring-offset-0" : "opacity-[0.72] hover:opacity-100"
              }`}
            >
              <input
                type="checkbox"
                checked={on}
                onChange={() => toggleVisibleStatus(status)}
              />
              <span className="min-w-0 flex-1 leading-snug">{status}</span>
            </label>
          );
        })}
      </div>
      <div className="toolbar-dropdown-footer">
        <button
          type="button"
          className="toolbar-dropdown-footer-btn"
          title="Show stories in every status"
          onClick={() => {
            setVisibleStatuses([...statusFilterOptions]);
            setIsStatusFilterOpen(false);
          }}
        >
          Show all
        </button>
        <button
          type="button"
          className="toolbar-dropdown-footer-btn"
          title="Go back to the default status selection"
          onClick={() => {
            setVisibleStatuses(defaultVisibleStatusOptions);
            setIsStatusFilterOpen(false);
          }}
        >
          Default
        </button>
        <button
          type="button"
          className="toolbar-dropdown-footer-btn"
          title="Untick every status"
          onClick={() => {
            setVisibleStatuses([]);
            setIsStatusFilterOpen(false);
          }}
        >
          Clear
        </button>
      </div>
    </div>
  );
}

/** Issue type filter: tick types to show, or Show all / Clear. */
export function TypeFilterPanel({ typeFilter, typeFilterOptions, setTypeFilter, setTypeFilterOpen }: {
  typeFilter: string[];
  typeFilterOptions: string[];
  setTypeFilter: Dispatch<SetStateAction<string[]>>;
  setTypeFilterOpen: (open: boolean) => void;
}) {
  return (
    <div
      className="toolbar-dropdown-shell absolute left-0 z-20 mt-2 w-[min(100vw-1.5rem,15rem)]"
      aria-label="Filter tasks by type"
    >
      <ToolbarDropdownHeader
        title="Issue type"
        subtitle={`${typeFilter.length} of ${typeFilterOptions.length} types visible. Rows without a type count as Story.`}
      />
      <div className="max-h-[min(14rem,calc(100vh-12rem))] space-y-1 overflow-y-auto px-2 py-2">
        {typeFilterOptions.map((type) => {
          const on = typeFilter.some(
            (selected) => selected.trim().toLowerCase() === type.trim().toLowerCase(),
          );
          return (
            <label
              key={type}
              className={`toolbar-menu-choice ${on ? "toolbar-menu-choice-on" : ""}`}
            >
              <input
                type="checkbox"
                className="mt-0.5"
                checked={on}
                onChange={() =>
                  setTypeFilter((prev) =>
                    on
                      ? prev.filter(
                          (selected) =>
                            selected.trim().toLowerCase() !== type.trim().toLowerCase(),
                        )
                      : [...prev, type],
                  )
                }
              />
              <span className="min-w-0 flex-1 font-semibold leading-snug text-slate-900">{type}</span>
            </label>
          );
        })}
      </div>
      <div className="toolbar-dropdown-footer">
        <button
          type="button"
          className="toolbar-dropdown-footer-btn"
          title="Show every issue type"
          onClick={() => {
            setTypeFilter([...typeFilterOptions]);
            setTypeFilterOpen(false);
          }}
        >
          Show all
        </button>
        <button
          type="button"
          className="toolbar-dropdown-footer-btn"
          title="Untick every issue type"
          onClick={() => {
            setTypeFilter([]);
            setTypeFilterOpen(false);
          }}
        >
          Clear
        </button>
      </div>
    </div>
  );
}

/** Owner filter: EM / Team / PM, with a people picker for Team and PM. */
export function OwnerFilterPanel({ ownerBuckets, clearOwnerFilter, toggleOwnerBucket, teamPeopleGroups, pmPeopleGroups, pickedTeamPeople, pickedPmPeople, clearScopePeople, toggleOwnerPerson, setOwnerFilterOpen }: {
  ownerBuckets: OwnerBucket[];
  clearOwnerFilter: () => void;
  toggleOwnerBucket: (bucket: OwnerBucket) => void;
  teamPeopleGroups: OwnerPeopleGroup[];
  pmPeopleGroups: OwnerPeopleGroup[];
  pickedTeamPeople: string[];
  pickedPmPeople: string[];
  clearScopePeople: (bucket: "team" | "pm") => void;
  toggleOwnerPerson: (name: string) => void;
  setOwnerFilterOpen: (open: boolean) => void;
}) {
  return (
    <div
      className="toolbar-dropdown-shell owner-filter-shell absolute left-0 z-20 mt-2 w-[min(100vw-1.5rem,16rem)]"
      aria-label="Filter by owner"
    >
      <ToolbarDropdownHeader title="Owner" subtitle="Tick any mix. A story shows when it matches one of them." />
      <div className="relative space-y-1 px-2 py-2">
        <label
          className={`toolbar-menu-choice ${ownerBuckets.length === 0 ? "toolbar-menu-choice-on" : ""}`}
          title="Clear EM, Team, and PM and show every owner"
        >
          <input
            type="checkbox"
            className="mt-0.5"
            checked={ownerBuckets.length === 0}
            onChange={clearOwnerFilter}
          />
          <span className="min-w-0">
            <span className="block font-semibold text-slate-900">All</span>
            <span className="mt-0.5 block text-[11px] font-normal leading-snug text-slate-500">
              EM, team, and PM
            </span>
          </span>
        </label>
        {(
          [
            { value: "em" as const, label: "EM", hint: "Assigned to this squad’s EM", people: false },
            {
              value: "team" as const,
              label: "Team",
              hint: "Engineers and QC, not EM or PM. Pick people on the right.",
              people: true,
            },
            {
              value: "pm" as const,
              label: "PM",
              hint: "Assignee is a squad PM, or the Story lists one. Pick PMs on the right.",
              people: true,
            },
          ] as const
        ).map((option) => {
          const on = ownerBuckets.includes(option.value);
          return (
            <label
              key={option.value}
              className={`toolbar-menu-choice ${on ? "toolbar-menu-choice-on" : ""}`}
              title={option.people ? `${option.label}: choose specific people in the panel on the right` : undefined}
            >
              <input
                type="checkbox"
                className="mt-0.5"
                checked={on}
                onChange={() => toggleOwnerBucket(option.value)}
              />
              <span className="min-w-0">
                <span className="block font-semibold text-slate-900">{option.label}</span>
                <span className="mt-0.5 block text-[11px] font-normal leading-snug text-slate-500">
                  {option.hint}
                </span>
              </span>
              {option.people ? (
                <span className="owner-choice-arrow" aria-hidden>
                  ›
                </span>
              ) : null}
            </label>
          );
        })}
        {ownerBuckets.includes("team") || ownerBuckets.includes("pm") ? (
          <div className="toolbar-dropdown-shell owner-people-flyout" aria-label="Pick owner people">
            {(
              [
                ownerBuckets.includes("team")
                  ? {
                      key: "team" as const,
                      title: "Team people",
                      empty: "engineers or QC",
                      allLabel: "All team",
                      groups: teamPeopleGroups,
                      picked: pickedTeamPeople,
                      showRole: true,
                    }
                  : null,
                ownerBuckets.includes("pm")
                  ? {
                      key: "pm" as const,
                      title: "Squad PMs",
                      empty: "PMs",
                      allLabel: "All PMs",
                      groups: pmPeopleGroups,
                      picked: pickedPmPeople,
                      showRole: false,
                    }
                  : null,
              ].filter((panel) => panel !== null)
            ).map((panel) => (
              <div key={panel.key}>
                <ToolbarDropdownHeader
                  title={panel.title}
                  subtitle="Shows what Jira assigns them, including EM and PM stories."
                />
                {panel.groups.length === 0 ? (
                  <p className="px-3 py-2.5 text-[12px] text-slate-500">No {panel.empty} on Resources yet.</p>
                ) : (
                  <div className="owner-people-picker">
                    <label
                      className="owner-people-option owner-people-option-all"
                      title={`Show every ${panel.title} story`}
                    >
                      <input
                        type="checkbox"
                        checked={panel.picked.length === 0}
                        onChange={() => clearScopePeople(panel.key)}
                      />
                      <span>{panel.allLabel}</span>
                    </label>
                    <div className="owner-people-list">
                      {panel.groups.map((group) => (
                        <div key={group.label}>
                          {panel.showRole ? <div className="owner-people-group-label">{group.label}</div> : null}
                          {group.names.map((name) => (
                            <label
                              key={name}
                              className="owner-people-option"
                              title={`Show what Jira assigns to ${name}`}
                            >
                              <input
                                type="checkbox"
                                checked={panel.picked.includes(name)}
                                onChange={() => toggleOwnerPerson(name)}
                              />
                              <span className="truncate">{name}</span>
                            </label>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : null}
      </div>
      <div className="toolbar-dropdown-footer">
        <button
          type="button"
          className="toolbar-dropdown-footer-btn"
          title="Show stories from every owner"
          onClick={() => {
            clearOwnerFilter();
            setOwnerFilterOpen(false);
          }}
        >
          Reset
        </button>
      </div>
    </div>
  );
}

/** Kind filter: stories, standalone items, or both. */
export function KindFilterPanel({ kindFilter, setKindFilter, setKindFilterOpen }: {
  kindFilter: KindFilter;
  setKindFilter: (value: KindFilter) => void;
  setKindFilterOpen: (open: boolean) => void;
}) {
  return (
    <div
      className="toolbar-dropdown-shell absolute left-0 z-20 mt-2 w-[min(100vw-1.5rem,16rem)]"
      aria-label="Filter by kind"
    >
      <ToolbarDropdownHeader title="Kind" subtitle="Stories versus standalone Jira items." />
      <div className="space-y-1 px-2 py-2">
        {(
          [
            { value: "all" as const, label: "All", hint: "Stories and standalone" },
            { value: "stories" as const, label: "Stories", hint: "Jira stories" },
            {
              value: "standalone" as const,
              label: "Standalone",
              hint: "Bugs, tasks, and items with no parent story",
            },
          ] as const
        ).map((option) => {
          const on = kindFilter === option.value;
          return (
            <label
              key={option.value}
              className={`toolbar-menu-choice ${on ? "toolbar-menu-choice-on" : ""}`}
            >
              <input
                type="radio"
                name="story-kind-filter"
                className="mt-0.5"
                checked={on}
                onChange={() => setKindFilter(option.value)}
              />
              <span className="min-w-0">
                <span className="block font-semibold text-slate-900">{option.label}</span>
                <span className="mt-0.5 block text-[11px] font-normal leading-snug text-slate-500">
                  {option.hint}
                </span>
              </span>
            </label>
          );
        })}
      </div>
      <div className="toolbar-dropdown-footer">
        <button
          type="button"
          className="toolbar-dropdown-footer-btn"
          title="Show stories and standalone items"
          onClick={() => {
            setKindFilter("all");
            setKindFilterOpen(false);
          }}
        >
          Reset
        </button>
      </div>
    </div>
  );
}

/** Sort menu: default, status, release date, order (a release group stays together) or last update. */
export function SortMenuPanel({ dashboardSort, setDashboardSort, setUnpushedOrder, setIsSortMenuOpen }: {
  dashboardSort: DashboardSortMode;
  setDashboardSort: (mode: DashboardSortMode) => void;
  setUnpushedOrder: (order: string[] | null) => void;
  setIsSortMenuOpen: (open: boolean) => void;
}) {
  return (
    <div
      className="toolbar-dropdown-shell absolute left-0 top-full z-30 mt-2 w-[min(100vw-1.5rem,24rem)]"
      role="listbox"
      aria-label="Sort"
    >
      <ToolbarDropdownHeader
        title="Sort"
        subtitle="A release group always stays together. Default is Order, then status, then release date."
      />
      <div className="space-y-1 px-2 py-2">
        {(
          [
            ["default", "Default", "Group stays together. Order, then status, then release date"],
            ["status", "Status", "Group stays together at its furthest status"],
            ["release", "Release date", "Group stays together at its soonest date. Blocked stays at the end"],
            ["order", "Order", "Group stays together at its lowest Order"],
            ["lastUpdate", "Last update", "Oldest update first, stories with no update last. Each story on its own"],
          ] as const
        ).map(([mode, label, hint]) => {
          const on = dashboardSort === mode;
          return (
            <button
              key={mode}
              type="button"
              role="option"
              aria-selected={on}
              className={`toolbar-menu-item ${on ? "toolbar-menu-item-active" : ""}`}
              title={hint}
              onClick={() => {
                setUnpushedOrder(null);
                setDashboardSort(mode);
                setIsSortMenuOpen(false);
              }}
            >
              <span className="min-w-0">
                <span className="block">{label}</span>
                <span className="toolbar-dropdown-subtitle block">{hint}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Tasks menu: add one task, bulk insertion, bulk edit details, zero-hour tickets. */
export function TasksMenuPanel({ isEditor, handleAddTask, setTasksMenuOpen, setIsBulkAddOpen, orderedTasks, visibleSelectedCount, selectedTasks, openBulkAssignees, setZeroHourOpen }: {
  isEditor: boolean;
  handleAddTask: () => void;
  setTasksMenuOpen: (open: boolean) => void;
  setIsBulkAddOpen: (open: boolean) => void;
  orderedTasks: Task[];
  visibleSelectedCount: number;
  selectedTasks: Task[];
  openBulkAssignees: (taskIds: string[], reason: BulkAssigneesReason) => void;
  setZeroHourOpen: (open: boolean) => void;
}) {
  return (
    <div
      className="toolbar-dropdown-shell absolute right-0 z-20 mt-2 w-[min(100vw-1.5rem,24rem)]"
      role="menu"
      aria-label="Add tasks"
    >
      <ToolbarDropdownHeader
        title="Tasks"
        subtitle="Create one task, or paste several at once."
      />
      <p className="menu-flow-note">{TASKS_MENU_NOTE}</p>
      <div className="space-y-1 px-2 py-2">
        {isEditor ? (
          <button
            type="button"
            role="menuitem"
            className="toolbar-menu-item"
            title={ADD_SINGULAR_HINT}
            onClick={handleAddTask}
          >
            Add singular task
          </button>
        ) : null}
        {isEditor ? (
          <button
            type="button"
            role="menuitem"
            className="toolbar-menu-item"
            title={BULK_INSERT_HINT}
            onClick={() => {
              setTasksMenuOpen(false);
              setIsBulkAddOpen(true);
            }}
          >
            Bulk insertion
          </button>
        ) : null}
        {isEditor ? (
          <button
            type="button"
            role="menuitem"
            className="toolbar-menu-item"
            disabled={orderedTasks.length === 0}
            title={
              visibleSelectedCount > 0
                ? `Edit status, people and hours (BE / FE / Mobile / QC / PM / buffer) for the ${visibleSelectedCount} ticked ${visibleSelectedCount === 1 ? "story" : "stories"} in a spreadsheet`
                : "Edit status, people and hours (BE / FE / Mobile / QC / PM / buffer) for every visible story in a spreadsheet"
            }
            onClick={() =>
              openBulkAssignees(
                (visibleSelectedCount > 0 ? selectedTasks : orderedTasks).map((task) => task.id),
                "manual",
              )
            }
          >
            Bulk edit details
          </button>
        ) : null}
        <button
          type="button"
          role="menuitem"
          className="toolbar-menu-item"
          title={ZERO_HOUR_TICKETS_HINT}
          onClick={() => {
            setTasksMenuOpen(false);
            setZeroHourOpen(true);
          }}
        >
          Zero-hour tickets
        </button>
      </div>
    </div>
  );
}
