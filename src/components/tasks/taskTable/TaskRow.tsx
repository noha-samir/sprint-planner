"use client";

import { Fragment, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { format } from "date-fns";
import {
  getProductionReleaseDateFrom,
} from "@/lib/scheduler/calendar";
import { isJiraStoryLink, buildJiraIssueBrowseUrl, buildSubtaskStatusChips, JIRA_NEEDS_PUSH_TAG, formatJiraPendingChangesHint, formatRevertToJiraHint, type JiraPendingChange } from "@/lib/tracker/shared";
import { issueTypeChipClass } from "@/lib/ui/issueTypeChip";
import {
  isStandaloneIssueType,
} from "@/lib/planner/taskIssueFilters";
import { getCurrentStoryPhase, getStatusPhase, type StoryPhase } from "@/lib/scheduler/currentPhase";
import { mobileAppLabel } from "@/lib/scheduler/mobilePlatform";
import { isOwnerPmStory } from "@/lib/planner/pmStoryFlag";
import {
  isOwnerPeopleMatch,
} from "@/lib/planner/ownerPeopleFilter";
import { buildTaskDetailsSummaryChips, buildTaskDetailsSummaryRows } from "@/lib/planner/taskDetailsSummary";
import {
  thursdayReleaseChipLabel,
  type MobileAppFlag,
  type Resource,
  type Task,
} from "@/lib/scheduler/types";
import { NumberStepper } from "@/components/common/NumberStepper";
import { OrderInput } from "@/components/common/OrderInput";
import { StoryLinkWithPreview } from "@/components/tasks/StoryLinkWithPreview";
import { ReleaseGroupInput } from "@/components/tasks/ReleaseGroupInput";
import { taskStatuses } from "@/store/usePlannerStore";
import {
  noReleaseDateLabel,
  statusChipClass,
  statusRowClass,
} from "@/lib/scheduler/taskStatus";
import {
  DETAILS_ESTIMATE_COLUMNS,
  DETAILS_ESTIMATE_GRID_TEMPLATE,
  DETAILS_ESTIMATE_TOTAL_PERCENT,
  RELEASE_GROUP_HELP,
  assigneeLabel,
  assigneePickerHint,
  canCalculateRelease,
  clampHours,
  developmentHours,
  fmtDateOnly,
  fmtTimeOnly,
  formatTagLabel,
  lastJiraSyncLabel,
  openAssigneeInsight,
  splitTodoLines,
  storyDisplayName,
  storyHref,
  toggleName,
  totalEffortHours,
  type AssigneePickerKind,
  type AssigneePickerOpen,
} from "./helpers";
import {
  DetailsCornerToggle,
  EstimateCell,
} from "./parts";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { Config, ScheduledTask } from "@/lib/scheduler/types";
import type { NudeReleaseGroupColor } from "@/lib/planner/releaseGroupColors";

/** Everything a task row reads from the table: its state, derived lookups and handlers. */
export type TaskRowContext = {
  taskResultMap: Map<string, ScheduledTask>;
  config: Config;
  pendingMarkProgressIds: Set<string>;
  pendingJiraChangesById: Map<string, JiraPendingChange[]>;
  isEditor: boolean;
  expandedDetailsTaskIdSet: Set<string>;
  detailsColumnsVisible: boolean;
  expandedSubtaskTaskIdSet: Set<string>;
  subtaskStatusesVisible: boolean;
  updateTask: (id: string, patch: Partial<Task>) => void;
  assigneePickerOpen: AssigneePickerOpen;
  toggleAssigneePicker: (taskId: string, kind: AssigneePickerKind, trigger: HTMLElement) => void;
  renderTablePickerPortal: (
    taskId: string,
    kind: AssigneePickerKind,
    content: ReactNode,
    options?: { multiselectable?: boolean; ariaLabel?: string; statusPanel?: boolean },
  ) => ReactNode;
  renderSquadAssigneeOptions: (options: Resource[], selected: string[], assign: (name: string) => void) => ReactNode;
  beOptions: Resource[];
  assigneeTagClass: (name: string) => string;
  resources: Resource[];
  setInsightResourceName: Dispatch<SetStateAction<string | null>>;
  feOptions: Resource[];
  mobileOptions: Resource[];
  mobileOptionsOpen: { taskId: string; trigger: HTMLElement } | null;
  toggleMobileOptions: (taskId: string, trigger: HTMLElement) => void;
  mobileOptionsPanelRef: RefObject<HTMLDivElement | null>;
  mobileOptionsPos: { top: number; left: number; width: number };
  setMoStartDateModalId: Dispatch<SetStateAction<string | null>>;
  updateIntegrationFlags: (
    task: Task,
    patch: Partial<{ needsDevOps: boolean; needsCdc: boolean; needsDbSync: boolean; needsOtherSquad: boolean; needsThirdParty: boolean }>,
  ) => void;
  qcOptions: Resource[];
  pmOptions: Resource[];
  canManageSprintLifecycle: boolean;
  focusTaskId: string | null;
  orderedTasks: Task[];
  selectedTaskIdSet: Set<string>;
  toggleTaskSelected: (taskId: string) => void;
  releaseGroupColorMap: Map<string, NudeReleaseGroupColor>;
  activeSquadId: string | null;
  jiraSyncInProgress: boolean;
  pushTasksToJira: (taskIds: string[]) => void;
  revertTaskToJira: (task: Task, changes: JiraPendingChange[]) => void;
  scheduleCommentsPrefetch: (storyLink: string) => void;
  cancelCommentsPrefetch: () => void;
  setCommentsTaskId: Dispatch<SetStateAction<string | null>>;
  ownerPeopleMatchSet: Set<string>;
  squadPmNames: string[];
  setAssigneePickerOpen: Dispatch<SetStateAction<AssigneePickerOpen>>;
  setTodoModalDraft: Dispatch<SetStateAction<string>>;
  setTaskTodoModalId: Dispatch<SetStateAction<string | null>>;
  storyFieldsOpen: { taskId: string; trigger: HTMLElement } | null;
  setIsBulkStoryMenuOpen: Dispatch<SetStateAction<boolean>>;
  setStoryFieldsDraft: Dispatch<SetStateAction<{ storyName: string; storyLink: string }>>;
  setStoryFieldsOpen: Dispatch<SetStateAction<{ taskId: string; trigger: HTMLElement } | null>>;
  toggleDetailsExpanded: (taskId: string) => void;
  revealStatusInFilter: (status: string) => void;
  toggleSubtaskStatusesExpanded: (taskId: string) => void;
  isUatTrackingEnabled: boolean;
  setSelectedTimelineTaskId: Dispatch<SetStateAction<string | null>>;
  expandedJiraTaskIdSet: Set<string>;
  toggleJiraExpanded: (taskId: string) => void;
  tableColSpan: number;
};

/** One story row of the task table, plus its estimate panel row when the details are opened under it. */
export function TaskRow({ task, taskIndex, ctx }: { task: Task; taskIndex: number; ctx: TaskRowContext }) {
  const {
    taskResultMap,
    config,
    pendingMarkProgressIds,
    pendingJiraChangesById,
    isEditor,
    expandedDetailsTaskIdSet,
    detailsColumnsVisible,
    expandedSubtaskTaskIdSet,
    subtaskStatusesVisible,
    updateTask,
    assigneePickerOpen,
    toggleAssigneePicker,
    renderTablePickerPortal,
    renderSquadAssigneeOptions,
    beOptions,
    assigneeTagClass,
    resources,
    setInsightResourceName,
    feOptions,
    mobileOptions,
    mobileOptionsOpen,
    toggleMobileOptions,
    mobileOptionsPanelRef,
    mobileOptionsPos,
    setMoStartDateModalId,
    updateIntegrationFlags,
    qcOptions,
    pmOptions,
    canManageSprintLifecycle,
    focusTaskId,
    orderedTasks,
    selectedTaskIdSet,
    toggleTaskSelected,
    releaseGroupColorMap,
    activeSquadId,
    jiraSyncInProgress,
    pushTasksToJira,
    revertTaskToJira,
    scheduleCommentsPrefetch,
    cancelCommentsPrefetch,
    setCommentsTaskId,
    ownerPeopleMatchSet,
    squadPmNames,
    setAssigneePickerOpen,
    setTodoModalDraft,
    setTaskTodoModalId,
    storyFieldsOpen,
    setIsBulkStoryMenuOpen,
    setStoryFieldsDraft,
    setStoryFieldsOpen,
    toggleDetailsExpanded,
    revealStatusInFilter,
    toggleSubtaskStatusesExpanded,
    isUatTrackingEnabled,
    setSelectedTimelineTaskId,
    expandedJiraTaskIdSet,
    toggleJiraExpanded,
    tableColSpan,
  } = ctx;
  const computed = taskResultMap.get(task.id);
  const noReleaseLabel = noReleaseDateLabel(task.status);
  const productionReleaseDate = computed?.releaseDate
    ? computed.productionReleaseDate ?? getProductionReleaseDateFrom(computed.releaseDate, config)
    : null;
  const currentPhase = computed
    ? getCurrentStoryPhase({ ...computed, replanFromStep: task.replanFromStep })
    : getStatusPhase(task.status);
  const phaseClass = (phase: StoryPhase) => (currentPhase === phase ? "phase-current" : "");
  const storyLabel = storyDisplayName(task);
  const todoLineCount = splitTodoLines(task.taskNotes).length;
  const needsMarkProgress = pendingMarkProgressIds.has(task.id);
  const pendingJiraChanges = pendingJiraChangesById.get(task.id);
  const needsPushHint = pendingJiraChanges
    ? formatJiraPendingChangesHint(pendingJiraChanges, lastJiraSyncLabel(task), isEditor)
    : "";
  const taskNumber = taskIndex + 1;
  const detailsRows = buildTaskDetailsSummaryRows(task);
  const detailsChips = buildTaskDetailsSummaryChips(task);
  const detailsExpanded = expandedDetailsTaskIdSet.has(task.id);
  // Standalone issues (Bug/Task/…) have no role breakdown: always show their Dev/Testing chips.
  const standaloneRow = isStandaloneIssueType(task.issueType);
  const showEstimateColumns = !standaloneRow && detailsColumnsVisible;
  const showEstimatePanel = !standaloneRow && !detailsColumnsVisible && detailsExpanded;
  const subtaskCount = task.jira?.subtasks?.length ?? 0;
  const rowSubtasksExpanded = expandedSubtaskTaskIdSet.has(task.id);
  const subtaskStatusChips =
    subtaskStatusesVisible || rowSubtasksExpanded ? buildSubtaskStatusChips(task) : [];
  const rowSubtaskChipsClosable = !subtaskStatusesVisible && rowSubtasksExpanded;
  const renderEstimateCells = (inline: boolean) => (
    <>
      <EstimateCell inline={inline} className="details-group-cell details-group-start min-w-0">
        <div className={`phase-be w-full min-w-0 ${phaseClass("BE")}`}>
          <div className="phase-box-header">
            <div className="phase-col-label">BE Devs</div>
            <NumberStepper
              value={task.beHours}
              min={0}
              max={80}
              disabled={!isEditor}
              className="shrink-0"
              aria-label="Backend hours"
              onChange={(value) => updateTask(task.id, { beHours: clampHours(value ?? 0) })}
            />
          </div>
          <div className="relative">
            {isEditor ? (
              <button
                type="button"
                className="assignee-picker-trigger"
                aria-expanded={assigneePickerOpen?.taskId === task.id && assigneePickerOpen?.kind === "be"}
                aria-haspopup="listbox"
                title={assigneePickerHint("backend developers", task.beDevs)}
                onClick={(event) => toggleAssigneePicker(task.id, "be", event.currentTarget)}
              >
                <span className={`min-w-0 truncate ${task.beDevs.length === 0 ? "text-slate-500" : ""}`}>
                  {task.beDevs.length === 0 ? "Choose…" : `${task.beDevs.length} selected`}
                </span>
                <span className="text-slate-400" aria-hidden>
                  ▾
                </span>
              </button>
            ) : (
              <div className="assignee-picker-summary truncate">
                {task.beDevs.length === 0 ? "None" : `${task.beDevs.length} selected`}
              </div>
            )}
            {isEditor
              ? renderTablePickerPortal(
                  task.id,
                  "be",
                  renderSquadAssigneeOptions(beOptions, task.beDevs, (name) =>
                    updateTask(task.id, { beDevs: toggleName(task.beDevs, name) }),
                  ),
                  { multiselectable: true },
                )
              : null}
          </div>
          <div className="flex flex-wrap gap-0.5">
            {task.beDevs.map((name) => (
              <button
                key={name}
                type="button"
                className={assigneeTagClass(name)}
                title={`${name} — planned hours`}
                onClick={() => openAssigneeInsight(name, resources, setInsightResourceName)}
              >
                {assigneeLabel(name, resources)}
              </button>
            ))}
          </div>
        </div>
      </EstimateCell>
      <EstimateCell inline={inline} className="details-group-cell min-w-0">
        <div className={`phase-fe w-full min-w-0 ${phaseClass("FE")}`}>
          <div className="phase-box-header">
            <div className="phase-col-label">FE Devs</div>
            <NumberStepper
              value={task.feHours}
              min={0}
              max={80}
              disabled={!isEditor}
              className="shrink-0"
              aria-label="Frontend hours"
              onChange={(value) => updateTask(task.id, { feHours: clampHours(value ?? 0) })}
            />
          </div>
          <div className="relative">
            {isEditor ? (
              <button
                type="button"
                className="assignee-picker-trigger"
                aria-expanded={assigneePickerOpen?.taskId === task.id && assigneePickerOpen?.kind === "fe"}
                aria-haspopup="listbox"
                title={assigneePickerHint("frontend developers", task.feDevs)}
                onClick={(event) => toggleAssigneePicker(task.id, "fe", event.currentTarget)}
              >
                <span className={`min-w-0 truncate ${task.feDevs.length === 0 ? "text-slate-500" : ""}`}>
                  {task.feDevs.length === 0 ? "Choose…" : `${task.feDevs.length} selected`}
                </span>
                <span className="text-slate-400" aria-hidden>
                  ▾
                </span>
              </button>
            ) : (
              <div className="assignee-picker-summary truncate">
                {task.feDevs.length === 0 ? "None" : `${task.feDevs.length} selected`}
              </div>
            )}
            {isEditor
              ? renderTablePickerPortal(
                  task.id,
                  "fe",
                  renderSquadAssigneeOptions(feOptions, task.feDevs, (name) =>
                    updateTask(task.id, { feDevs: toggleName(task.feDevs, name) }),
                  ),
                  { multiselectable: true },
                )
              : null}
          </div>
          <div className="flex flex-wrap gap-0.5">
            {task.feDevs.map((name) => (
              <button
                key={name}
                type="button"
                className={assigneeTagClass(name)}
                title={`${name} — planned hours`}
                onClick={() => openAssigneeInsight(name, resources, setInsightResourceName)}
              >
                {assigneeLabel(name, resources)}
              </button>
            ))}
          </div>
        </div>
      </EstimateCell>
      <EstimateCell inline={inline} className="details-group-cell min-w-0">
        <div className="mobile-phase-row">
          <div
            className={`mobile-phase-platforms${task.needsIos ? " mobile-phase-platforms-split" : ""}`}
          >
            <div className={`phase-android w-full min-w-0 ${phaseClass("Android")}`}>
              <div className="phase-box-header">
                <div className="phase-col-label">Android</div>
                <div className="mobile-header-hours-row">
                  <div className="mobile-meta-info">
                    {task.moStartDate ? (
                      <span
                        className="mobile-meta-chip"
                        title={`Mobile start: ${task.moStartDate}`}
                      >
                        {task.moStartDate.slice(5)}
                      </span>
                    ) : null}
                    {task.mobileApp === "star" || task.mobileApp === "hubs" ? (
                      <span
                        className="mobile-meta-chip"
                        title={mobileAppLabel(task.mobileApp) ?? undefined}
                      >
                        {task.mobileApp === "star" ? "Star" : "Hubs"}
                      </span>
                    ) : null}
                  </div>
                  <NumberStepper
                    value={task.androidHours}
                    min={0}
                    max={80}
                    disabled={!isEditor}
                    className="shrink-0"
                    aria-label="Android hours"
                    onChange={(value) =>
                      updateTask(task.id, { androidHours: clampHours(value ?? 0) })
                    }
                  />
                </div>
              </div>
              <div className="mobile-android-controls">
                <div className="relative min-w-0 mobile-android-choose">
                  {isEditor ? (
                    <button
                      type="button"
                      className="assignee-picker-trigger"
                      aria-expanded={
                        assigneePickerOpen?.taskId === task.id && assigneePickerOpen?.kind === "android"
                      }
                      aria-haspopup="listbox"
                      title={assigneePickerHint("Android developers", task.androidDevs)}
                      onClick={(event) => toggleAssigneePicker(task.id, "android", event.currentTarget)}
                    >
                      <span
                        className={`min-w-0 truncate ${task.androidDevs.length === 0 ? "text-slate-500" : ""}`}
                      >
                        {task.androidDevs.length === 0 ? "Choose…" : `${task.androidDevs.length} selected`}
                      </span>
                      <span className="text-slate-400" aria-hidden>
                        ▾
                      </span>
                    </button>
                  ) : (
                    <div className="assignee-picker-summary truncate">
                      {task.androidDevs.length === 0 ? "None" : `${task.androidDevs.length} selected`}
                    </div>
                  )}
                  {isEditor
                    ? renderTablePickerPortal(
                        task.id,
                        "android",
                        renderSquadAssigneeOptions(mobileOptions, task.androidDevs, (name) =>
                          updateTask(task.id, { androidDevs: toggleName(task.androidDevs, name) }),
                        ),
                        { multiselectable: true },
                      )
                    : null}
                </div>
                <button
                  type="button"
                  className={`mobile-options-toggle${
                    mobileOptionsOpen?.taskId === task.id ? " mobile-options-toggle-on" : ""
                  }`}
                  aria-expanded={mobileOptionsOpen?.taskId === task.id}
                  title="Mobile options: app, iOS need and mobile start date"
                  onClick={(event) => toggleMobileOptions(task.id, event.currentTarget)}
                >
                  {mobileOptionsOpen?.taskId === task.id ? "Opts ▴" : "Opts ▾"}
                </button>
                {mobileOptionsOpen?.taskId === task.id && typeof document !== "undefined"
                  ? createPortal(
                      <div
                        ref={mobileOptionsPanelRef}
                        className="mobile-options-panel mobile-options-dropdown-portal"
                        role="region"
                        aria-label="Mobile options"
                        style={{
                          position: "fixed",
                          top: mobileOptionsPos.top,
                          left: mobileOptionsPos.left,
                          width: mobileOptionsPos.width,
                          zIndex: 1000,
                        }}
                      >
                        <div className="mobile-options-row">
                          <span className="mobile-options-label">Start date</span>
                          <button
                            type="button"
                            className="mobile-options-action"
                            disabled={!isEditor}
                            title={
                              task.moStartDate
                                ? `Mobile start: ${task.moStartDate}`
                                : "Optional Mobile start date"
                            }
                            aria-label="Mobile start date"
                            onClick={() => setMoStartDateModalId(task.id)}
                          >
                            {task.moStartDate ? task.moStartDate : "Pick date…"}
                          </button>
                        </div>
                        <div className="mobile-options-row">
                          <span className="mobile-options-label">App</span>
                          {isEditor ? (
                            <select
                              className="mobile-options-action mobile-options-select"
                              value={task.mobileApp ?? "none"}
                              aria-label="Mobile app flag"
                              onChange={(event) =>
                                updateTask(task.id, {
                                  mobileApp: event.target.value as MobileAppFlag,
                                })
                              }
                            >
                              <option value="none">None</option>
                              <option value="star">Star app</option>
                              <option value="hubs">Hubs app</option>
                            </select>
                          ) : (
                            <span className="mobile-options-readonly">
                              {mobileAppLabel(task.mobileApp) ?? "None"}
                            </span>
                          )}
                        </div>
                        <label className="mobile-options-row mobile-options-row-toggle">
                          <span className="mobile-options-label">Needs iOS</span>
                          <input
                            type="checkbox"
                            className="mobile-options-checkbox"
                            disabled={!isEditor}
                            checked={task.needsIos}
                            onChange={(event) => {
                              if (event.target.checked) {
                                updateTask(task.id, { needsIos: true });
                                return;
                              }
                              updateTask(task.id, {
                                needsIos: false,
                                iosHours: 0,
                                iosDevs: [],
                              });
                            }}
                          />
                        </label>
                      </div>,
                      document.body,
                    )
                  : null}
              </div>
              <div className="flex flex-wrap gap-0.5">
                {task.androidDevs.map((name) => (
                  <button
                    key={name}
                    type="button"
                    className={assigneeTagClass(name)}
                    title={`${name} — planned hours`}
                    onClick={() => openAssigneeInsight(name, resources, setInsightResourceName)}
                  >
                    {assigneeLabel(name, resources)}
                  </button>
                ))}
              </div>
            </div>
            {task.needsIos ? (
              <div className={`phase-ios w-full min-w-0 ${phaseClass("IOS")}`}>
                <div className="phase-box-header">
                  <div className="phase-col-label">IOS</div>
                  <NumberStepper
                    value={task.iosHours}
                    min={0}
                    max={80}
                    disabled={!isEditor}
                    className="shrink-0"
                    aria-label="IOS hours"
                    onChange={(value) => updateTask(task.id, { iosHours: clampHours(value ?? 0) })}
                  />
                </div>
                <div className="relative min-w-0">
                  {isEditor ? (
                    <button
                      type="button"
                      className="assignee-picker-trigger"
                      aria-expanded={
                        assigneePickerOpen?.taskId === task.id && assigneePickerOpen?.kind === "ios"
                      }
                      aria-haspopup="listbox"
                      title={assigneePickerHint("iOS developers", task.iosDevs)}
                      onClick={(event) => toggleAssigneePicker(task.id, "ios", event.currentTarget)}
                    >
                      <span
                        className={`min-w-0 truncate ${task.iosDevs.length === 0 ? "text-slate-500" : ""}`}
                      >
                        {task.iosDevs.length === 0 ? "Choose…" : `${task.iosDevs.length} selected`}
                      </span>
                      <span className="text-slate-400" aria-hidden>
                        ▾
                      </span>
                    </button>
                  ) : (
                    <div className="assignee-picker-summary truncate">
                      {task.iosDevs.length === 0 ? "None" : `${task.iosDevs.length} selected`}
                    </div>
                  )}
                  {isEditor
                    ? renderTablePickerPortal(
                        task.id,
                        "ios",
                        renderSquadAssigneeOptions(mobileOptions, task.iosDevs, (name) =>
                          updateTask(task.id, { iosDevs: toggleName(task.iosDevs, name) }),
                        ),
                        { multiselectable: true },
                      )
                    : null}
                </div>
                <div className="flex flex-wrap gap-0.5">
                  {task.iosDevs.map((name) => (
                    <button
                      key={name}
                      type="button"
                      className={assigneeTagClass(name)}
                      title={`${name} — planned hours`}
                      onClick={() => openAssigneeInsight(name, resources, setInsightResourceName)}
                    >
                      {assigneeLabel(name, resources)}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </EstimateCell>
      <EstimateCell inline={inline} className="details-group-cell min-w-0">
        <div className={`phase-int w-full min-w-0 ${phaseClass("Integration")}`}>
          <div className="phase-box-header">
            <div className="phase-col-label">Integration</div>
            <NumberStepper
              value={task.integrationHours}
              min={0}
              max={80}
              disabled={!isEditor}
              className="shrink-0"
              aria-label="Integration hours"
              onChange={(value) =>
                updateTask(task.id, { integrationHours: clampHours(value ?? 0) })
              }
            />
          </div>
          {(() => {
            const intSelectedCount = [
              task.integrationFlags?.needsDevOps,
              task.integrationFlags?.needsCdc,
              task.integrationFlags?.needsDbSync,
              task.integrationFlags?.needsOtherSquad,
              task.integrationFlags?.needsThirdParty,
            ].filter(Boolean).length;
            return (
              <div className="relative">
                {isEditor ? (
                  <button
                    type="button"
                    className="assignee-picker-trigger"
                    aria-expanded={
                      assigneePickerOpen?.taskId === task.id && assigneePickerOpen?.kind === "int"
                    }
                    aria-haspopup="listbox"
                    title="Choose integration needs (DevOps, CDC, DB sync, other squad, third party)"
                    onClick={(event) => toggleAssigneePicker(task.id, "int", event.currentTarget)}
                  >
                    <span className={`min-w-0 truncate ${intSelectedCount === 0 ? "text-slate-500" : ""}`}>
                      {intSelectedCount === 0
                        ? "Choose…"
                        : `${intSelectedCount} selected`}
                    </span>
                    <span className="text-slate-400" aria-hidden>
                      ▾
                    </span>
                  </button>
                ) : (
                  <div className="assignee-picker-summary truncate">
                    {intSelectedCount === 0 ? "None" : `${intSelectedCount} flag${intSelectedCount === 1 ? "" : "s"} on`}
                  </div>
                )}
                {isEditor
                  ? renderTablePickerPortal(
                      task.id,
                      "int",
                      <>
                        <label className="assignee-picker-option">
                          <input
                            type="checkbox"
                            checked={task.integrationFlags?.needsDevOps ?? false}
                            onChange={(event) =>
                              updateIntegrationFlags(task, { needsDevOps: event.target.checked })
                            }
                          />
                          <span>DevOps Needed</span>
                        </label>
                        <label className="assignee-picker-option">
                          <input
                            type="checkbox"
                            checked={task.integrationFlags?.needsCdc ?? false}
                            onChange={(event) =>
                              updateIntegrationFlags(task, { needsCdc: event.target.checked })
                            }
                          />
                          <span>CDC Needed</span>
                        </label>
                        <label className="assignee-picker-option">
                          <input
                            type="checkbox"
                            checked={task.integrationFlags?.needsDbSync ?? false}
                            onChange={(event) =>
                              updateIntegrationFlags(task, { needsDbSync: event.target.checked })
                            }
                          />
                          <span>DB Sync Needed</span>
                        </label>
                        <label className="assignee-picker-option">
                          <input
                            type="checkbox"
                            checked={task.integrationFlags?.needsOtherSquad ?? false}
                            onChange={(event) =>
                              updateIntegrationFlags(task, {
                                needsOtherSquad: event.target.checked,
                              })
                            }
                          />
                          <span>Other Squad Needed</span>
                        </label>
                        <label className="assignee-picker-option">
                          <input
                            type="checkbox"
                            checked={task.integrationFlags?.needsThirdParty ?? false}
                            onChange={(event) =>
                              updateIntegrationFlags(task, { needsThirdParty: event.target.checked })
                            }
                          />
                          <span>Third Party Needed</span>
                        </label>
                      </>,
                      { multiselectable: true },
                    )
                  : null}
              </div>
            );
          })()}
          <div className="flex flex-wrap gap-0.5">
            {task.integrationFlags?.needsDevOps ? (
              <span className="tag bg-white/70 text-current" title="DevOps needed">
                DevOps
              </span>
            ) : null}
            {task.integrationFlags?.needsCdc ? (
              <span className="tag bg-white/70 text-current" title="CDC needed">
                CDC
              </span>
            ) : null}
            {task.integrationFlags?.needsDbSync ? (
              <span className="tag bg-white/70 text-current" title="DB sync needed">
                DB sync
              </span>
            ) : null}
            {task.integrationFlags?.needsOtherSquad ? (
              <span className="tag bg-white/70 text-current" title="Other squad needed">
                Other squad
              </span>
            ) : null}
            {task.integrationFlags?.needsThirdParty ? (
              <span className="tag bg-white/70 text-current" title="Third party needed">
                3rd party
              </span>
            ) : null}
          </div>
        </div>
      </EstimateCell>
      <EstimateCell inline={inline} className="details-group-cell min-w-0">
        <div className={`phase-qc w-full min-w-0 ${phaseClass("QC")}`}>
          <div className="phase-box-header">
            <div className="phase-col-label">QC Eng</div>
            <NumberStepper
              value={task.qcHours}
              min={0}
              max={80}
              disabled={!isEditor}
              className="shrink-0"
              aria-label="QC hours"
              onChange={(value) => updateTask(task.id, { qcHours: clampHours(value ?? 0) })}
            />
          </div>
          <div className="relative">
            {isEditor ? (
              <button
                type="button"
                className="assignee-picker-trigger"
                aria-expanded={assigneePickerOpen?.taskId === task.id && assigneePickerOpen?.kind === "qc"}
                aria-haspopup="listbox"
                title={assigneePickerHint("QC engineers", task.qcs)}
                onClick={(event) => toggleAssigneePicker(task.id, "qc", event.currentTarget)}
              >
                <span className={`min-w-0 truncate ${task.qcs.length === 0 ? "text-slate-500" : ""}`}>
                  {task.qcs.length === 0 ? "Choose…" : `${task.qcs.length} selected`}
                </span>
                <span className="text-slate-400" aria-hidden>
                  ▾
                </span>
              </button>
            ) : (
              <div className="assignee-picker-summary truncate">
                {task.qcs.length === 0 ? "None" : `${task.qcs.length} selected`}
              </div>
            )}
            {isEditor
              ? renderTablePickerPortal(
                  task.id,
                  "qc",
                  renderSquadAssigneeOptions(qcOptions, task.qcs, (name) =>
                    updateTask(task.id, { qcs: toggleName(task.qcs, name) }),
                  ),
                  { multiselectable: true },
                )
              : null}
          </div>
          <div className="flex flex-wrap gap-0.5">
            {task.qcs.map((name) => (
              <button
                key={name}
                type="button"
                className={assigneeTagClass(name)}
                title={`${name} — planned hours`}
                onClick={() => openAssigneeInsight(name, resources, setInsightResourceName)}
              >
                {assigneeLabel(name, resources)}
              </button>
            ))}
          </div>
        </div>
      </EstimateCell>
      <EstimateCell inline={inline} className="details-group-cell details-group-end min-w-0 align-top">
        <div className="phase-pm-stack flex min-w-0 flex-col gap-1">
          <div className="phase-pm w-full min-w-0">
            <div className="phase-box-header">
              <div className="phase-col-label">PM</div>
            </div>
            <div className="relative">
              {isEditor ? (
                <button
                  type="button"
                  className="assignee-picker-trigger"
                  aria-expanded={
                    assigneePickerOpen?.taskId === task.id && assigneePickerOpen?.kind === "pm"
                  }
                  aria-haspopup="listbox"
                  title={assigneePickerHint("product managers", task.productManagers)}
                  onClick={(event) => toggleAssigneePicker(task.id, "pm", event.currentTarget)}
                >
                  <span
                    className={`min-w-0 truncate ${
                      (task.productManagers?.length ?? 0) === 0 ? "text-slate-500" : ""
                    }`}
                  >
                    {(task.productManagers?.length ?? 0) === 0
                      ? "Choose…"
                      : `${task.productManagers?.length ?? 0} selected`}
                  </span>
                  <span className="text-slate-400" aria-hidden>
                    ▾
                  </span>
                </button>
              ) : (
                <div className="assignee-picker-summary truncate">
                  {(task.productManagers?.length ?? 0) === 0
                    ? "None"
                    : `${task.productManagers?.length ?? 0} selected`}
                </div>
              )}
              {isEditor
                ? renderTablePickerPortal(
                    task.id,
                    "pm",
                    pmOptions.length === 0 ? (
                      <p className="px-2 py-1.5 text-[11px] text-slate-500">
                        No PMs on Resources yet. Add them under Product Manager team.
                      </p>
                    ) : (
                      renderSquadAssigneeOptions(pmOptions, task.productManagers ?? [], (name) =>
                        updateTask(task.id, {
                          productManagers: toggleName(task.productManagers ?? [], name),
                        }),
                      )
                    ),
                    { multiselectable: true },
                  )
                : null}
            </div>
            <div className="flex flex-wrap gap-0.5">
              {(task.productManagers ?? []).map((name) => (
                <button
                  key={name}
                  type="button"
                  className={assigneeTagClass(name)}
                  title={name}
                  onClick={() => openAssigneeInsight(name, resources, setInsightResourceName)}
                >
                  {assigneeLabel(name, resources)}
                </button>
              ))}
            </div>
          </div>
          <div className="phase-pm-buffer-row">
            <span className="phase-pm-buffer-label">Buff</span>
            <NumberStepper
              value={task.bufferHours ?? 0}
              min={0}
              max={80}
              disabled={!canManageSprintLifecycle}
              className="shrink-0"
              title={
                canManageSprintLifecycle
                  ? "Buffer hours after QC (before release)"
                  : "Only EM / Super Admin can set buffer hours"
              }
              aria-label="Buffer hours"
              onChange={(value) => updateTask(task.id, { bufferHours: clampHours(value ?? 0) })}
            />
          </div>
        </div>
      </EstimateCell>
    </>
  );
  return (
    <Fragment key={task.id}>
    <tr
      data-task-id={task.id}
      className={`task-row border-t border-slate-200 ${statusRowClass(task.status)}${needsMarkProgress ? " task-row-pending-mark-progress" : ""}${pendingJiraChanges ? " task-row-needs-push" : ""}${focusTaskId === task.id ? " task-row-focus" : ""}`}
    >
      <td className="story-select-col" title={needsPushHint || undefined}>
          <div className="story-select-cell-stack">
            <span
              className="story-select-task-tag"
              title={`Row ${taskNumber} of ${orderedTasks.length} in this view`}
              aria-label={`Row ${taskNumber}`}
            >
              <svg className="story-select-task-tag-svg" viewBox="0 0 32 32" aria-hidden>
                <defs>
                  <linearGradient id={`fold-face-${task.id}`} x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#edf2f7" />
                    <stop offset="55%" stopColor="#c5d0de" />
                    <stop offset="100%" stopColor="#9aa8ba" />
                  </linearGradient>
                </defs>
                <path
                  className="story-select-task-tag-face"
                  d="M0 0 H32 L0 32 Z"
                  fill={`url(#fold-face-${task.id})`}
                />
              </svg>
              <span className="story-select-task-tag-num">{taskNumber}</span>
            </span>
            <label
              className={`story-select-check-wrap${isEditor ? "" : " pointer-events-none opacity-50"}`}
              title={isEditor ? `Select ${storyLabel}` : "View only"}
            >
              <input
                type="checkbox"
                className="story-select-checkbox"
                checked={isEditor && selectedTaskIdSet.has(task.id)}
                disabled={!isEditor}
                onChange={() => {
                  if (!isEditor) return;
                  toggleTaskSelected(task.id);
                }}
                aria-label={`Select ${storyLabel}`}
              />
            </label>
            <OrderInput
              value={task.poPriority}
              disabled={!isEditor}
              onChange={(value) => {
                if (!isEditor) return;
                updateTask(task.id, { poPriority: value });
              }}
            />
            <ReleaseGroupInput
              taskId={task.id}
              value={task.releaseGroup ?? null}
              storyLabel={storyLabel}
              colorMap={releaseGroupColorMap}
              help={RELEASE_GROUP_HELP}
              disabled={!isEditor}
              onCommit={(next) => {
                if (!isEditor) return;
                updateTask(task.id, { releaseGroup: next });
              }}
            />
          </div>
        </td>
      <td className="story-name-cell">
        <div className="story-cell-group min-w-0">
          <div className="story-name-row">
            <div className="story-title-wrap">
              {(() => {
                const href = storyHref(task.storyLink);
                return href ? (
                <StoryLinkWithPreview
                  href={href}
                  label={storyLabel}
                  storyLink={task.storyLink}
                  squadId={activeSquadId}
                  className="story-title-link"
                />
                ) : (
                <span className="story-title-text" title={storyLabel}>
                  {storyLabel}
                </span>
                );
              })()}
            </div>
          </div>
          <div className="story-fields-menu story-fields-menu-below">
              {pendingJiraChanges ? (
                <button
                  type="button"
                  className="task-flag-chip task-story-type-chip task-flag-chip-needs-push"
                  aria-disabled={!isEditor || jiraSyncInProgress}
                  aria-label={`${storyLabel} needs push to Jira: ${pendingJiraChanges.length} changed fields`}
                  title={needsPushHint}
                  onClick={() => {
                    if (!isEditor || jiraSyncInProgress) return;
                    pushTasksToJira([task.id]);
                  }}
                >
                  <span className="needs-push-dot" aria-hidden />
                  <span className="task-flag-chip-label">↑ Needs push · {pendingJiraChanges.length}</span>
                </button>
              ) : null}
              {pendingJiraChanges && isEditor ? (
                <button
                  type="button"
                  className="task-flag-chip task-story-type-chip task-flag-chip-revert-push"
                  aria-disabled={jiraSyncInProgress}
                  aria-label={`Undo planner edits on ${storyLabel} and put back the Jira values`}
                  title={formatRevertToJiraHint(pendingJiraChanges)}
                  onClick={() => revertTaskToJira(task, pendingJiraChanges)}
                >
                  <span className="task-flag-chip-label">↺</span>
                </button>
              ) : null}
              {isJiraStoryLink(task.storyLink) ? (
                <button
                  type="button"
                  className="task-flag-chip task-story-type-chip task-flag-chip-comments"
                  aria-label={`Jira comments on ${storyLabel}`}
                  title={isEditor ? "Read and add Jira comments" : "Read Jira comments"}
                  onPointerEnter={() => scheduleCommentsPrefetch(task.storyLink)}
                  onPointerLeave={cancelCommentsPrefetch}
                  onFocus={() => scheduleCommentsPrefetch(task.storyLink)}
                  onBlur={cancelCommentsPrefetch}
                  onClick={() => setCommentsTaskId(task.id)}
                >
                  <span className="task-flag-chip-label">💬 Comments</span>
                </button>
              ) : null}
              {task.issueType ? (
                <span
                  className={`task-flag-chip task-story-type-chip ${issueTypeChipClass(task.issueType)}`}
                  title={`Issue type: ${task.issueType}${task.jiraAssigneeName ? `\nJira assignee: ${task.jiraAssigneeName}` : ""}`}
                >
                  <span className="task-flag-chip-label">{task.issueType}</span>
                </span>
              ) : null}
              {task.jiraAssigneeName && isOwnerPeopleMatch(task.jiraAssigneeName, ownerPeopleMatchSet) ? (
                <span
                  className="task-flag-chip task-story-type-chip task-flag-chip-jira-assignee"
                  title={`Jira assignee of this ${task.issueType || "story"}: ${task.jiraAssigneeName}`}
                >
                  <span className="task-flag-chip-label">Assignee · {task.jiraAssigneeName}</span>
                </span>
              ) : null}
              {task.isEmStory ? (
                <span
                  className="task-flag-chip task-story-type-chip task-flag-chip-type-em"
                  title="Jira assignee matches this squad’s Engineering Manager (User Management email)"
                >
                  <span className="task-flag-chip-label">EM</span>
                </span>
              ) : null}
              {isOwnerPmStory(task, squadPmNames, resources) ? (
                <span
                  className="task-flag-chip task-story-type-chip task-flag-chip-type-pm"
                  title="Jira assignee is a squad PM, or this Story lists that PM in Product Managers"
                >
                  <span className="task-flag-chip-label">PM</span>
                </span>
              ) : null}
              {(task.tags ?? []).filter((tag) => tag !== JIRA_NEEDS_PUSH_TAG).map((tag) =>
                isEditor ? (
                  <span
                    key={tag}
                    className="task-flag-chip task-story-type-chip task-flag-chip-tag group inline-flex items-start gap-1"
                    title={tag}
                  >
                    <span className="task-flag-chip-label">{formatTagLabel(tag)}</span>
                    <button
                      type="button"
                      className="shrink-0 text-slate-500 opacity-0 transition group-hover:opacity-100 hover:text-rose-700 focus-visible:opacity-100 focus-visible:outline-none"
                      aria-label={`Remove tag ${tag}`}
                      title={`Remove the "${formatTagLabel(tag)}" tag`}
                      onClick={() => {
                        setAssigneePickerOpen(null);
                        updateTask(task.id, {
                          tags: (task.tags ?? []).filter((item) => item !== tag),
                        });
                      }}
                    >
                      ×
                    </button>
                  </span>
                ) : (
                  <span
                    key={tag}
                    className="task-flag-chip task-story-type-chip task-flag-chip-tag"
                    title={tag}
                  >
                    <span className="task-flag-chip-label">{formatTagLabel(tag)}</span>
                  </span>
                ),
              )}
              {todoLineCount > 0 ? (
                <button
                  type="button"
                  className="task-flag-chip task-story-type-chip task-flag-chip-todo"
                  title="Open this story's todo list"
                  onClick={() => {
                    setAssigneePickerOpen(null);
                    setTodoModalDraft(task.taskNotes ?? "");
                    setTaskTodoModalId(task.id);
                  }}
                >
                  <span className="task-flag-chip-label">Todo ({todoLineCount})</span>
                </button>
              ) : null}
              {isEditor ? (
                <div className="story-est-edit-group">
                  <button
                    type="button"
                    className={`story-fields-menu-btn${storyFieldsOpen?.taskId === task.id ? " story-fields-menu-btn-open" : ""}`}
                    aria-expanded={storyFieldsOpen?.taskId === task.id}
                    aria-haspopup="true"
                    aria-label={`Edit name and link for ${storyLabel}`}
                    title="Edit name & link"
                    onClick={(event) => {
                      event.stopPropagation();
                      const trigger = event.currentTarget;
                      setIsBulkStoryMenuOpen(false);
                      setAssigneePickerOpen(null);
                      setStoryFieldsDraft({
                        storyName: task.storyName ?? "",
                        storyLink: task.storyLink ?? "",
                      });
                      setStoryFieldsOpen((open) =>
                        open?.taskId === task.id ? null : { taskId: task.id, trigger },
                      );
                    }}
                  >
                    Edit link
                    <span aria-hidden>{storyFieldsOpen?.taskId === task.id ? "▴" : "▾"}</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>
      </td>
      {showEstimateColumns ? (
      renderEstimateCells(false)
      ) : (
      <td
        className={`task-details-col align-top${
          detailsColumnsVisible
            ? " details-group-cell details-group-start details-group-end"
            : " details-corner-host"
        }`}
        colSpan={detailsColumnsVisible ? DETAILS_ESTIMATE_COLUMNS.length : 1}
      >
        {standaloneRow ? null : (
          <DetailsCornerToggle
            expanded={detailsExpanded}
            storyLabel={storyLabel}
            onToggle={() => toggleDetailsExpanded(task.id)}
          />
        )}
        <div className="task-details-cell">
          <div className="task-details-summary">
            <div
              className="task-details-chip-rows"
              title={detailsChips.map((chip) => chip.label).join(" · ")}
            >
              {detailsRows.length > 0 ? (
                detailsRows.map((row) => (
                  <div key={row.key} className="task-details-chip-row">
                    {row.left ? (
                      <span
                        className={`task-details-chip ${row.left.toneClass}${
                          row.left.incomplete ? " task-details-chip-incomplete" : ""
                        }`}
                      >
                        {row.left.label}
                      </span>
                    ) : (
                      <span className="task-details-chip-slot" aria-hidden />
                    )}
                    {row.right ? (
                      <span
                        className={`task-details-chip ${row.right.toneClass}${
                          row.right.incomplete ? " task-details-chip-incomplete" : ""
                        }`}
                      >
                        {row.right.label}
                      </span>
                    ) : (
                      <span className="task-details-chip-slot" aria-hidden />
                    )}
                  </div>
                ))
              ) : (
                <span className="task-details-empty">No estimates</span>
              )}
            </div>
          </div>
        </div>
      </td>
      )}
      <td className="status-col align-top">
        <div className="flex justify-center">
          <div className="relative w-full min-w-0">
            {isEditor ? (
              <>
                <button
                  type="button"
                  className={`task-status-picker-trigger ${statusChipClass(task.status)}`}
                  title={task.status}
                  aria-expanded={
                    assigneePickerOpen?.taskId === task.id && assigneePickerOpen?.kind === "status"
                  }
                  aria-haspopup="listbox"
                  onClick={(event) => toggleAssigneePicker(task.id, "status", event.currentTarget)}
                >
                  <span className="task-status-picker-trigger-label">{task.status}</span>
                  <span className="mt-0.5 shrink-0 text-[9px] text-slate-500" aria-hidden>
                    ▾
                  </span>
                </button>
                {renderTablePickerPortal(
                  task.id,
                  "status",
                  <div className="flex flex-col gap-px">
                    {taskStatuses.map((status) => (
                      <button
                        key={status}
                        type="button"
                        role="option"
                        title={status}
                        aria-selected={task.status === status}
                        className={`task-status-picker-option ${statusChipClass(status)} ${
                          task.status === status
                            ? "ring-1 ring-blue-500/90 ring-offset-0"
                            : "hover:brightness-[0.98]"
                        }`}
                        onClick={() => {
                          revealStatusInFilter(status);
                          updateTask(task.id, { status });
                          setAssigneePickerOpen(null);
                        }}
                      >
                        {status}
                      </button>
                    ))}
                  </div>,
                  { ariaLabel: "Story status", statusPanel: true },
                )}
              </>
            ) : (
              <div
                className={`task-status-picker-summary ${statusChipClass(task.status)} rounded-md`}
                title={task.status}
              >
                {task.status}
              </div>
            )}
          </div>
        </div>
        {!subtaskStatusesVisible && subtaskCount > 0 && !rowSubtasksExpanded ? (
          <button
            type="button"
            className="subtask-row-toggle"
            aria-expanded={false}
            aria-label={`Show Jira subtask statuses for ${storyLabel}`}
            title="Show subtask statuses for this story"
            onClick={() => toggleSubtaskStatusesExpanded(task.id)}
          >
            <span>{`${subtaskCount} ${subtaskCount === 1 ? "subtask" : "subtasks"}`}</span>
            <span className="subtask-row-toggle-chevron" aria-hidden>
              ▾
            </span>
          </button>
        ) : null}
        {subtaskStatusChips.length > 0 ? (
          <div
            className={`subtask-status-chips${rowSubtaskChipsClosable ? " subtask-status-chips-closable" : ""}`}
            aria-label="Jira subtask statuses"
          >
            {rowSubtaskChipsClosable ? (
              <button
                type="button"
                className="subtask-chips-close"
                aria-label={`Hide Jira subtask statuses for ${storyLabel}`}
                title="Hide subtask statuses for this story"
                onClick={() => toggleSubtaskStatusesExpanded(task.id)}
              >
                ×
              </button>
            ) : null}
            {subtaskStatusChips.map((chip) => {
              const href = buildJiraIssueBrowseUrl(task.storyLink, chip.key);
              const chipClass = `subtask-status-chip ${chip.status ? statusChipClass(chip.status) : "status-chip-default"}`;
              return href ? (
                <a
                  key={chip.key}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={chipClass}
                  title={chip.title}
                >
                  {chip.label}
                </a>
              ) : (
                <span key={chip.key} className={chipClass} title={chip.title}>
                  {chip.label}
                </span>
              );
            })}
          </div>
        ) : null}
      </td>
      <td className="release-col align-top text-center text-[13px] font-bold text-slate-900">
        <div className="release-date-stack">
          <div className="release-date-card">
            <div className="release-date-label">UAT</div>
            {noReleaseLabel ? (
              <span className="release-date-empty" title={noReleaseLabel}>
                {noReleaseLabel}
              </span>
            ) : computed?.releaseDate ? (
              <div className="release-date-value">
                <span className="release-date-line">
                  {fmtDateOnly(computed.releaseDate)} <span aria-hidden>•</span> {fmtTimeOnly(computed.releaseDate)}
                </span>
              </div>
            ) : canCalculateRelease(task) ? (
              <span className="release-date-empty">
                {isUatTrackingEnabled ? "Pending" : "—"}
              </span>
            ) : (
              <span className="release-date-empty">Add hours</span>
            )}
          </div>
          <div className="release-date-card release-date-card-production">
            <div className="release-date-label release-date-label-production">Production</div>
            {noReleaseLabel ? (
              <span
                className="release-date-empty release-date-line-production"
                title={noReleaseLabel}
              >
                {noReleaseLabel}
              </span>
            ) : productionReleaseDate ? (
              <div className="release-date-value">
                <span className="release-date-line release-date-line-production">
                  {fmtDateOnly(productionReleaseDate)} <span aria-hidden>•</span> {fmtTimeOnly(productionReleaseDate)}
                </span>
              </div>
            ) : canCalculateRelease(task) ? (
              <span className="release-date-empty release-date-line-production">
                {isUatTrackingEnabled ? "Pending" : "—"}
              </span>
            ) : (
              <span className="release-date-empty release-date-line-production">Add hours</span>
            )}
          </div>
        </div>
      </td>
      <td className="flags-col align-top">
        <div className="flex w-full min-w-0 flex-wrap content-start gap-0.5">
          {task.carryToNextSprint ? (
            <span
              className="task-flag-chip task-flag-chip-next-sprint"
              title="This story is carried to the next sprint"
            >
              <span className="task-flag-chip-label">Next sprint</span>
            </span>
          ) : null}
          {needsMarkProgress ? (
            <span
              className="task-flag-chip task-flag-chip-need-remark"
              title={
                "Need remark — hours or schedule changed since the last Mark Progress Now, so this story's Cur UAT / Production dates are out of date (violet stripe).\n" +
                "Fix: click Mark Progress Now in the toolbar.\n" +
                "This is about planner dates only — it is not related to Jira (Jira changes show as the orange \"Needs push\" badge)."
              }
            >
              <span className="task-flag-chip-label">Need remark</span>
            </span>
          ) : null}
          {computed?.isOverflow ? (
            <span className="task-flag-chip task-flag-chip-overflow">
              <span className="task-flag-chip-label">Overflow</span>
            </span>
          ) : null}
          {computed
            ? (() => {
                const thursdayLabel = thursdayReleaseChipLabel(computed.thursdayReleaseScope);
                return thursdayLabel ? (
                  <span className="task-flag-chip task-flag-chip-thursday">
                    <span className="task-flag-chip-label">{thursdayLabel}</span>
                  </span>
                ) : null;
              })()
            : null}
        </div>
      </td>
      <td className="tools-col align-top">
        <div className="mx-auto flex w-full min-w-0 flex-col items-stretch justify-center gap-0.5 py-0">
          <div
            className="tools-hours-summary"
            title="Dev = BE + FE + Mobile + Integration · Total adds QC + Buffer"
          >
            <div className="tools-hours-item">
              <span className="tools-hours-label">Dev</span>
              <span className="tools-hours-value">{developmentHours(task)}h</span>
            </div>
            <div className="tools-hours-item">
              <span className="tools-hours-label">Total</span>
              <span className="tools-hours-value">{totalEffortHours(task)}h</span>
            </div>
          </div>
          <button
            type="button"
            className="row-action-btn row-action-primary w-full"
            title="Open this story's day-by-day timeline"
            onClick={() => setSelectedTimelineTaskId(task.id)}
          >
            📅 Timeline
          </button>
          {task.jira || isJiraStoryLink(task.storyLink) ? (
            <div className="tools-jira-block">
              <button
                type="button"
                className={`row-action-btn w-full ${
                  expandedJiraTaskIdSet.has(task.id) ? "row-action-emerald-on" : "row-action-emerald"
                }`}
                aria-expanded={expandedJiraTaskIdSet.has(task.id)}
                title={
                  expandedJiraTaskIdSet.has(task.id)
                    ? "Collapse the Jira updates panel"
                    : "Show when this story was last pushed to and pulled from Jira"
                }
                onClick={() => toggleJiraExpanded(task.id)}
              >
                {expandedJiraTaskIdSet.has(task.id) ? "Hide Jira ▴" : "Jira updates ▾"}
              </button>
              {expandedJiraTaskIdSet.has(task.id) ? (
                <div className="tools-jira-dropdown" role="region" aria-label="Jira updates">
                  <div>
                    Last push:{" "}
                    {task.jira?.lastPushedAt
                      ? format(new Date(task.jira.lastPushedAt), "dd MMM HH:mm")
                      : "—"}
                  </div>
                  <div>
                    Last pull:{" "}
                    {task.jira?.lastPulledAt
                      ? format(new Date(task.jira.lastPulledAt), "dd MMM HH:mm")
                      : "—"}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </td>
      </tr>
    {showEstimatePanel ? (
      <tr className={`task-details-panel-row ${statusRowClass(task.status)}`}>
        <td colSpan={tableColSpan}>
          <div
            className="task-details-panel"
            style={{ width: `${DETAILS_ESTIMATE_TOTAL_PERCENT}%`, gridTemplateColumns: DETAILS_ESTIMATE_GRID_TEMPLATE }}
          >
            {renderEstimateCells(true)}
          </div>
        </td>
      </tr>
    ) : null}
    </Fragment>
  );
}
