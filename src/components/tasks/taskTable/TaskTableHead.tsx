"use client";

/** Dashboard table header: select-all, the Actions menu and the column titles. */
import { createPortal } from "react-dom";
import {
  ACTIONS_MENU_PULL_HOVER,
  ACTIONS_MENU_PUSH_HOVER,
  JIRA_SPRINT_ACTION_HINT,
  PUSH_CREATES_NOTE,
} from "@/lib/planner/jiraTaskFlowCopy";
import {
  type Task,
} from "@/lib/scheduler/types";
import type { BulkAssigneesReason } from "@/components/tasks/BulkAssigneesModal";

import {
  DETAILS_ESTIMATE_COLUMNS,
  DETAILS_ESTIMATE_GRID_TEMPLATE,
  type BulkStorySubmenu,
} from "./helpers";
import {
  BulkMenuItem,
} from "./parts";
import type { Dispatch, ReactNode, RefObject, SetStateAction } from "react";
import type { JiraSyncMode, JiraSyncPhase, JiraSyncPreparing } from "@/store/useJiraSyncStore";

/** What the table header reads from the table: selection, bulk actions and column toggles. */
export type TaskTableHeadContext = {
  isEditor: boolean;
  bulkStoryMenuRef: RefObject<HTMLDivElement | null>;
  allVisibleSelected: boolean;
  orderedTasks: Task[];
  visibleSelectedCount: number;
  clearTaskSelection: () => void;
  selectAllVisibleTasks: () => void;
  bulkStoryButtonRef: RefObject<HTMLButtonElement | null>;
  isBulkStoryMenuOpen: boolean;
  jiraSyncInProgress: boolean;
  jiraSyncPreparing: JiraSyncPreparing | null;
  jiraSyncPhase: JiraSyncPhase;
  jiraSyncMode: JiraSyncMode | null;
  setIsSprintFilterOpen: Dispatch<SetStateAction<boolean>>;
  setIsStatusFilterOpen: Dispatch<SetStateAction<boolean>>;
  setStoryFieldsOpen: Dispatch<SetStateAction<{ taskId: string; trigger: HTMLElement } | null>>;
  setIsBulkStoryMenuOpen: Dispatch<SetStateAction<boolean>>;
  bulkStoryMenuPanelRef: RefObject<HTMLDivElement | null>;
  bulkStoryMenuPos: { top: number; left: number };
  selectedJiraPushEligibleCount: number;
  bulkSyncToJira: () => void;
  bulkPullFromJira: () => void;
  bulkStorySubmenu: BulkStorySubmenu | null;
  toggleBulkStorySubmenu: (submenu: BulkStorySubmenu) => void;
  addSelectedJiraSprints: () => void;
  clearSelectedJiraSprints: () => void;
  selectedJiraUpdatesVisible: boolean;
  toggleJiraUpdatesForSelected: () => void;
  addTodoForSelected: () => void;
  addTagForSelected: () => void;
  canManageSprintLifecycle: boolean;
  setBufferHoursForSelected: () => void;
  copyStoryLinksForSelected: () => void;
  openGroupStoriesForSelected: () => void;
  runAfterBulkMenuClose: (action: () => void | Promise<void>) => void;
  openBulkAssignees: (taskIds: string[], reason: BulkAssigneesReason) => void;
  selectedTasks: Task[];
  openBulkStatusForSelected: () => void;
  removeSelectedTasks: () => void;
  detailsColumnsVisible: boolean;
  detailsHeaderToggle: ReactNode;
  subtaskStatusesHeaderToggle: ReactNode;
};

/** The task table's header row: select-all, the bulk story menu and the column titles. */
export function TaskTableHead({ ctx }: { ctx: TaskTableHeadContext }) {
  const {
    isEditor,
    bulkStoryMenuRef,
    allVisibleSelected,
    orderedTasks,
    visibleSelectedCount,
    clearTaskSelection,
    selectAllVisibleTasks,
    bulkStoryButtonRef,
    isBulkStoryMenuOpen,
    jiraSyncInProgress,
    jiraSyncPreparing,
    jiraSyncPhase,
    jiraSyncMode,
    setIsSprintFilterOpen,
    setIsStatusFilterOpen,
    setStoryFieldsOpen,
    setIsBulkStoryMenuOpen,
    bulkStoryMenuPanelRef,
    bulkStoryMenuPos,
    selectedJiraPushEligibleCount,
    bulkSyncToJira,
    bulkPullFromJira,
    bulkStorySubmenu,
    toggleBulkStorySubmenu,
    addSelectedJiraSprints,
    clearSelectedJiraSprints,
    selectedJiraUpdatesVisible,
    toggleJiraUpdatesForSelected,
    addTodoForSelected,
    addTagForSelected,
    canManageSprintLifecycle,
    setBufferHoursForSelected,
    copyStoryLinksForSelected,
    openGroupStoriesForSelected,
    runAfterBulkMenuClose,
    openBulkAssignees,
    selectedTasks,
    openBulkStatusForSelected,
    removeSelectedTasks,
    detailsColumnsVisible,
    detailsHeaderToggle,
    subtaskStatusesHeaderToggle,
  } = ctx;
  return (
    <thead className="table-head">
        <tr>
        <th className="story-select-col text-center align-middle" title="Select stories, set PO schedule order (Ord), and release group (Grp)">
            {isEditor ? (
            <div className="story-header-select story-header-select-stack" ref={bulkStoryMenuRef}>
              <button
                type="button"
                className={`story-header-select-all-btn${
                  allVisibleSelected && orderedTasks.length > 0
                    ? " story-header-select-all-btn-on"
                    : visibleSelectedCount > 0
                      ? " story-header-select-all-btn-partial"
                      : ""
                }`}
                disabled={orderedTasks.length === 0}
                title={
                  allVisibleSelected
                    ? "Clear all visible stories"
                    : `Select all visible stories (${orderedTasks.length})`
                }
                aria-pressed={allVisibleSelected && orderedTasks.length > 0}
                onClick={() => {
                  if (allVisibleSelected) {
                    clearTaskSelection();
                  } else {
                    selectAllVisibleTasks();
                  }
                }}
              >
                <span className="story-header-select-all-check" aria-hidden>
                  {allVisibleSelected && orderedTasks.length > 0
                    ? "☑"
                    : visibleSelectedCount > 0
                      ? "▣"
                      : "☐"}
                </span>
                <span className="story-header-select-all-label">
                  {allVisibleSelected && orderedTasks.length > 0
                    ? "All on"
                    : visibleSelectedCount > 0
                      ? `${visibleSelectedCount}`
                      : "All"}
                </span>
              </button>
              <button
                ref={bulkStoryButtonRef}
                type="button"
                className={`story-header-act-btn${isBulkStoryMenuOpen ? " story-header-act-btn-open" : ""}${jiraSyncInProgress ? " story-header-act-btn-busy" : ""}`}
                aria-expanded={isBulkStoryMenuOpen}
                aria-haspopup="menu"
                aria-busy={jiraSyncInProgress}
                aria-label="Bulk story actions"
                disabled={jiraSyncInProgress}
                title={
                  jiraSyncInProgress
                    ? jiraSyncPreparing
                      ? `${jiraSyncPreparing.title}…`
                      : jiraSyncPhase === "saving"
                      ? "Saving planner after Jira sync…"
                      : jiraSyncMode === "pull"
                        ? "Pulling from Jira…"
                        : "Pushing to Jira…"
                    : visibleSelectedCount > 0
                      ? `Actions for ${visibleSelectedCount} selected ${visibleSelectedCount === 1 ? "story" : "stories"}`
                      : "Select stories, then open actions"
                }
                onClick={(event) => {
                  event.stopPropagation();
                  if (jiraSyncInProgress) return;
                  setIsSprintFilterOpen(false);
                  setIsStatusFilterOpen(false);
                  setStoryFieldsOpen(null);
                  setIsBulkStoryMenuOpen((open) => !open);
                }}
              >
                <span>
                  {jiraSyncInProgress
                    ? jiraSyncPreparing
                      ? "Checking…"
                      : jiraSyncPhase === "saving"
                      ? "Saving…"
                      : jiraSyncMode === "pull"
                        ? "Pulling…"
                        : "Pushing…"
                    : "Actions"}
                </span>
                <span className="story-header-act-chevron" aria-hidden>
                  {jiraSyncInProgress ? "…" : isBulkStoryMenuOpen ? "▴" : "▾"}
                </span>
              </button>
              {isBulkStoryMenuOpen && typeof document !== "undefined"
                ? createPortal(
                    <div
                      ref={bulkStoryMenuPanelRef}
                      className="toolbar-dropdown-shell story-actions-menu w-[22rem] text-left normal-case tracking-normal shadow-xl"
                      role="menu"
                      style={{
                        position: "fixed",
                        top: bulkStoryMenuPos.top,
                        left: bulkStoryMenuPos.left,
                        zIndex: 1000,
                      }}
                    >
                      <div className="space-y-0.5 p-1.5">
                        <button
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-45"
                          disabled={visibleSelectedCount === 0 || jiraSyncInProgress || selectedJiraPushEligibleCount === 0}
                          title={
                            visibleSelectedCount === 0
                              ? `Select stories first. ${ACTIONS_MENU_PUSH_HOVER} ${PUSH_CREATES_NOTE}`
                              : selectedJiraPushEligibleCount === 0
                                ? `${ACTIONS_MENU_PUSH_HOVER} ${PUSH_CREATES_NOTE}`
                                : `${ACTIONS_MENU_PUSH_HOVER} ${selectedJiraPushEligibleCount} selected. ${PUSH_CREATES_NOTE}`
                          }
                          onClick={bulkSyncToJira}
                        >
                          <span className="jira-sync-glyph jira-sync-glyph-push" aria-hidden>
                            ↑
                          </span>
                          Push to Jira
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-semibold text-sky-900 hover:bg-sky-50 disabled:opacity-45"
                          disabled={jiraSyncInProgress}
                          title={ACTIONS_MENU_PULL_HOVER}
                          onClick={bulkPullFromJira}
                        >
                          <span className="jira-sync-glyph jira-sync-glyph-pull" aria-hidden>
                            ↓
                          </span>
                          Pull from Jira
                        </button>
                        {isEditor ? (
                          <div className="story-actions-branch">
                            <button
                              type="button"
                              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-semibold text-slate-800 hover:bg-slate-50${bulkStorySubmenu === "sprint" ? " bg-slate-100" : ""}`}
                              aria-expanded={bulkStorySubmenu === "sprint"}
                              aria-haspopup="menu"
                              title={JIRA_SPRINT_ACTION_HINT}
                              onClick={() => toggleBulkStorySubmenu("sprint")}
                            >
                              <span className="w-4 shrink-0 text-center text-[12px] leading-none" aria-hidden>
                                ↻
                              </span>
                              <span className="min-w-0 flex-1">Jira sprint</span>
                              <span className="story-actions-branch-chevron" aria-hidden>
                                ›
                              </span>
                            </button>
                            {bulkStorySubmenu === "sprint" ? (
                              <div
                                className={`toolbar-dropdown-shell story-actions-submenu${
                                  bulkStoryMenuPos.left + 620 > window.innerWidth ? " story-actions-submenu-left" : ""
                                }${bulkStoryMenuPos.top + 140 > window.innerHeight ? " story-actions-submenu-up" : ""}`}
                                role="menu"
                                aria-label="Jira sprint"
                              >
                                <div className="space-y-0.5 p-1.5">
                                  <BulkMenuItem
                                    className="text-emerald-900 hover:bg-emerald-50"
                                    disabled={visibleSelectedCount === 0 || jiraSyncInProgress}
                                    title={
                                      visibleSelectedCount === 0
                                        ? "Select stories first"
                                        : "Put the selected stories on a Jira sprint."
                                    }
                                    glyph="+"
                                    onClick={addSelectedJiraSprints}
                                  >
                                    Add to sprint
                                  </BulkMenuItem>
                                  <BulkMenuItem
                                    className="text-amber-900 hover:bg-amber-50"
                                    disabled={visibleSelectedCount === 0 || jiraSyncInProgress}
                                    title={
                                      visibleSelectedCount === 0
                                        ? "Select stories first"
                                        : "Take the selected stories out of their Jira sprint. They stay on this board."
                                    }
                                    glyph="⌫"
                                    onClick={clearSelectedJiraSprints}
                                  >
                                    Remove from sprint
                                  </BulkMenuItem>
                                </div>
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                        <button
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-semibold text-orange-900 hover:bg-orange-50 disabled:opacity-45"
                          disabled={visibleSelectedCount === 0}
                          title={
                            visibleSelectedCount === 0
                              ? "Select stories first"
                              : selectedJiraUpdatesVisible
                                ? "Collapse the Jira updates panel for the selected stories"
                                : "Expand the Jira updates panel for the selected stories"
                          }
                          onClick={toggleJiraUpdatesForSelected}
                        >
                          <span className="w-4 text-center text-[12px] leading-none" aria-hidden>
                            {selectedJiraUpdatesVisible ? "▣" : "□"}
                          </span>
                          {selectedJiraUpdatesVisible ? "Hide Jira updates" : "Show Jira updates"}
                        </button>
                        <div className="story-actions-branch">
                          <button
                            type="button"
                            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-semibold text-slate-800 hover:bg-slate-50${bulkStorySubmenu === "board" ? " bg-slate-100" : ""}`}
                            aria-expanded={bulkStorySubmenu === "board"}
                            aria-haspopup="menu"
                            title="Changes saved on this board. They do not call Jira until you push."
                            onClick={() => toggleBulkStorySubmenu("board")}
                          >
                            <span className="w-4 shrink-0 text-center text-[12px] leading-none" aria-hidden>
                              ✎
                            </span>
                            <span className="min-w-0 flex-1">Board actions</span>
                            <span className="story-actions-branch-chevron" aria-hidden>
                              ›
                            </span>
                          </button>
                          {bulkStorySubmenu === "board" ? (
                            <div
                              className={`toolbar-dropdown-shell story-actions-submenu${
                                bulkStoryMenuPos.left + 620 > window.innerWidth ? " story-actions-submenu-left" : ""
                              }${bulkStoryMenuPos.top + 280 > window.innerHeight ? " story-actions-submenu-up" : ""}`}
                              role="menu"
                              aria-label="Board actions"
                            >
                              <div className="space-y-0.5 p-1.5">
                                <BulkMenuItem
                                  className="text-indigo-900 hover:bg-indigo-50"
                                  disabled={visibleSelectedCount === 0}
                                  title={visibleSelectedCount === 0 ? "Select stories first" : "Add a todo item to the selected stories"}
                                  glyph="✓"
                                  onClick={addTodoForSelected}
                                >
                                  Add Todo
                                </BulkMenuItem>
                                <BulkMenuItem
                                  className="text-orange-900 hover:bg-orange-50"
                                  disabled={visibleSelectedCount === 0}
                                  title={visibleSelectedCount === 0 ? "Select stories first" : "Add a tag to the selected stories"}
                                  glyph="#"
                                  onClick={addTagForSelected}
                                >
                                  Add Tag
                                </BulkMenuItem>
                                {canManageSprintLifecycle ? (
                                  <BulkMenuItem
                                    className="text-violet-900 hover:bg-violet-50"
                                    disabled={visibleSelectedCount === 0}
                                    title={visibleSelectedCount === 0 ? "Select stories first" : "Set PM buffer hours for the selected stories"}
                                    glyph="◷"
                                    onClick={setBufferHoursForSelected}
                                  >
                                    Set buffer hours…
                                  </BulkMenuItem>
                                ) : null}
                                <BulkMenuItem
                                  className="text-slate-800 hover:bg-slate-50"
                                  disabled={visibleSelectedCount === 0}
                                  title={
                                    visibleSelectedCount === 0
                                      ? "Select stories first"
                                      : "Copy selected story names as clickable links"
                                  }
                                  glyph="⎘"
                                  onClick={copyStoryLinksForSelected}
                                >
                                  Copy story links
                                </BulkMenuItem>
                                <BulkMenuItem
                                  className="text-violet-900 hover:bg-violet-50"
                                  disabled={visibleSelectedCount === 0}
                                  title={
                                    visibleSelectedCount === 0
                                      ? "Select stories first"
                                      : "Put the selected stories in one release group so they ship together (shared UAT / production dates)"
                                  }
                                  glyph="⧉"
                                  onClick={openGroupStoriesForSelected}
                                >
                                  Group stories
                                </BulkMenuItem>
                                <BulkMenuItem
                                  className="text-blue-900 hover:bg-blue-50"
                                  disabled={visibleSelectedCount === 0}
                                  title={
                                    visibleSelectedCount === 0
                                      ? "Select stories first"
                                      : "Edit status, people and hours (BE / FE / Mobile / QC / PM / buffer) for the selected stories in a spreadsheet"
                                  }
                                  glyph="☷"
                                  onClick={() =>
                                    runAfterBulkMenuClose(() =>
                                      openBulkAssignees(
                                        selectedTasks.map((task) => task.id),
                                        "manual",
                                      ),
                                    )
                                  }
                                >
                                  Bulk edit details…
                                </BulkMenuItem>
                                <BulkMenuItem
                                  className="text-cyan-900 hover:bg-cyan-50"
                                  disabled={visibleSelectedCount === 0}
                                  title={
                                    visibleSelectedCount === 0
                                      ? "Select stories first"
                                      : "Set one status on the selected stories (planner only — push to update Jira)"
                                  }
                                  glyph="◉"
                                  onClick={openBulkStatusForSelected}
                                >
                                  Set status…
                                </BulkMenuItem>
                              </div>
                            </div>
                          ) : null}
                        </div>
                        <BulkMenuItem
                          className="border-t border-slate-100 text-rose-800 hover:bg-rose-50"
                          disabled={visibleSelectedCount === 0}
                          title={visibleSelectedCount === 0 ? "Select stories first" : "Remove the selected stories from the planner"}
                          glyph="×"
                          onClick={removeSelectedTasks}
                        >
                          Remove {visibleSelectedCount === 1 ? "Task" : "Tasks"}
                        </BulkMenuItem>
                      </div>
                    </div>,
                    document.body,
                  )
                : null}
            </div>
            ) : (
              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">#</span>
            )}
          </th>
        <th className={`${detailsColumnsVisible ? "w-[16%]" : "w-[51%]"} text-center`}>Story</th>
        {detailsColumnsVisible ? (
          <th colSpan={DETAILS_ESTIMATE_COLUMNS.length} className="details-header-group text-center">
            <div className="header-toggle-cell header-toggle-cell-end">
              {detailsHeaderToggle}
              <div className="details-header-labels" style={{ gridTemplateColumns: DETAILS_ESTIMATE_GRID_TEMPLATE }}>
                <span>Backend</span>
                <span>Frontend</span>
                <span>Mobile</span>
                <span>Integration</span>
                <span>QC</span>
                <span>
                  PM <span className="text-[9px] font-normal normal-case text-slate-500">/ Buff</span>
                </span>
              </div>
            </div>
          </th>
        ) : (
          <th className="task-details-col w-[20%] text-center">
            <div className="header-toggle-cell header-toggle-cell-end">
              {detailsHeaderToggle}
              <span>Details</span>
            </div>
          </th>
        )}
        <th className="status-col text-center">
          <div className="header-toggle-cell">
            {subtaskStatusesHeaderToggle}
            <span>Status</span>
          </div>
        </th>
        <th className="release-col text-center leading-tight">
          <div className="flex flex-col items-center justify-center gap-0.5">
            <span>Release Dates</span>
          </div>
        </th>
        <th className="flags-col text-center">Flags</th>
        <th className="tools-col text-center">Tools</th>
      </tr>
    </thead>
  );
}
