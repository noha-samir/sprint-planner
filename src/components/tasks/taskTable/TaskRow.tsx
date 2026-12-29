"use client";

/** Dashboard table: one story row and its details row. */
import { Fragment } from "react";
import { format } from "date-fns";
import {
  getProductionReleaseDateFrom,
  lastWorkingWeekday,
  weekdayName,
} from "@/lib/scheduler/calendar";
import { isJiraStoryLink, buildJiraIssueBrowseUrl, buildSubtaskStatusChips, countJiraSubtasks, JIRA_NEEDS_PUSH_TAG, formatRevertToJiraHint, formatCommentTime } from "@/lib/tracker/shared";
import { blockedSubtaskKeys, needsBlockedQuestion } from "@/lib/storyUpdates/shared";
import { formatNeedsPushRowHint } from "./needsPushHint";
import { issueTypeChipClass } from "@/lib/ui/issueTypeChip";
import {
  isStandaloneIssueType,
} from "@/lib/planner/taskIssueFilters";
import { getCurrentStoryPhase, getStatusPhase, type StoryPhase } from "@/lib/scheduler/currentPhase";
import { isOwnerPmStory } from "@/lib/planner/pmStoryFlag";
import {
  isOwnerPeopleMatch,
} from "@/lib/planner/ownerPeopleFilter";
import { buildTaskDetailsSummaryChips, buildTaskDetailsSummaryRows } from "@/lib/planner/taskDetailsSummary";
import {
  thursdayReleaseChipLabel,
  type Task,
} from "@/lib/scheduler/types";
import { OrderInput } from "@/components/common/OrderInput";
import { StoryLinkWithPreview } from "@/components/tasks/StoryLinkWithPreview";
import { ReleaseGroupInput } from "@/components/tasks/ReleaseGroupInput";
import { useBoardSettings } from "@/lib/settings/boardSettingsClient";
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
  canCalculateRelease,
  developmentHours,
  fmtDateOnly,
  fmtTimeOnly,
  formatTagLabel,
  lastJiraSyncLabel,
  splitTodoLines,
  storyDisplayName,
  storyHref,
  totalEffortHours,
} from "./helpers";
import {
  DetailsCornerToggle,
} from "./parts";


import { EstimateCells } from "./EstimateCells";
import type { TaskRowContext } from "./rowContext";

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
    resources,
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
    canManageSprintLifecycle,
    storyUpdates,
    staleUpdateDaysById,
    setUpdatesTaskId,
  } = ctx;
  const { storyStatuses } = useBoardSettings();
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
    ? formatNeedsPushRowHint(pendingJiraChanges, lastJiraSyncLabel(task), isEditor)
    : "";
  const taskNumber = taskIndex + 1;
  const detailsRows = buildTaskDetailsSummaryRows(task);
  const detailsChips = buildTaskDetailsSummaryChips(task);
  const detailsExpanded = expandedDetailsTaskIdSet.has(task.id);
  // Standalone issues (Bug/Task/…) from Jira have no role breakdown: always show their Dev/Testing chips. One added
  // in the planner and not linked to Jira yet is edited like a story (there is nowhere else to set its hours).
  const standaloneRow =
    isStandaloneIssueType(task.issueType) && Boolean(task.jira || isJiraStoryLink(task.storyLink));
  const canOpenEstimates = !standaloneRow && !detailsColumnsVisible;
  const showEstimateColumns = !standaloneRow && detailsColumnsVisible;
  const showEstimatePanel = !standaloneRow && !detailsColumnsVisible && detailsExpanded;
  const subtaskCount = countJiraSubtasks(task);
  const rowSubtasksExpanded = expandedSubtaskTaskIdSet.has(task.id);
  const subtaskStatusChips =
    subtaskStatusesVisible || rowSubtasksExpanded ? buildSubtaskStatusChips(task) : [];
  const rowSubtaskChipsClosable = !subtaskStatusesVisible && rowSubtasksExpanded;
  const updateCount = storyUpdates.updatesByTask.get(task.id)?.length ?? 0;
  const latestUpdate = storyUpdates.latestByTask.get(task.id);
  const staleDays = staleUpdateDaysById.get(task.id) ?? null;
  const updatesHint = latestUpdate
    ? `Latest update · ${latestUpdate.authorName || "Someone"}, ${formatCommentTime(latestUpdate.createdAt)}:\n${latestUpdate.text}${
        staleDays !== null ? `\n\n⚠ No update for ${staleDays} working days.` : ""
      }\n\nClick to see all updates or add one.`
    : "No updates yet. Click to add the first one.";
  const blockedKeys = blockedSubtaskKeys(task);
  const askBlocked = canManageSprintLifecycle && needsBlockedQuestion(task, storyUpdates.blockedAcks[task.id]);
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
              <button
                type="button"
                className={`task-flag-chip task-story-type-chip task-flag-chip-updates${staleDays !== null ? " task-flag-chip-updates-stale" : ""}`}
                aria-label={`Updates on ${storyLabel}: ${updateCount}${staleDays !== null ? `, no update for ${staleDays} working days` : ""}`}
                title={updatesHint}
                onClick={() => {
                  setAssigneePickerOpen(null);
                  setUpdatesTaskId(task.id);
                }}
              >
                <span className="task-flag-chip-label">
                  📝{updateCount > 0 ? ` ${updateCount}` : ""}
                  {staleDays !== null ? ` · ⚠ ${staleDays}d` : ""}
                </span>
              </button>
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
      <EstimateCells inline={false} task={task} phaseClass={phaseClass} ctx={ctx} />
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
        <div
          className={`task-details-cell${canOpenEstimates ? " cursor-pointer" : ""}`}
          {...(canOpenEstimates
            ? {
                role: "button",
                tabIndex: 0,
                "aria-label": `Estimates of ${storyLabel}: ${detailsExpanded ? "close" : "open"} the editor`,
                title: detailsExpanded ? "Close the estimates editor" : "Edit this story's estimates",
                onClick: () => toggleDetailsExpanded(task.id),
                onKeyDown: (event: React.KeyboardEvent) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  toggleDetailsExpanded(task.id);
                },
              }
            : {})}
        >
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
                    {storyStatuses.map(({ name: status }) => (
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
        {blockedKeys.length > 0 ? (
          <div
            className="status-blocked-flag"
            title={`Blocked in Jira (last Pull or Push): ${blockedKeys.join(", ")}`}
          >
            ⛔ {blockedKeys.length} {blockedKeys.length === 1 ? "sub-task" : "sub-tasks"} blocked
          </div>
        ) : null}
        {askBlocked ? (
          <div className="status-blocked-question" role="group" aria-label={`Make ${storyLabel} Blocked?`}>
            <span>Make story Blocked?</span>
            <button
              type="button"
              title="Set this story's status to Blocked (push it to send it to Jira)"
              onClick={() => {
                revealStatusInFilter("Blocked");
                updateTask(task.id, { status: "Blocked" });
              }}
            >
              Yes
            </button>
            <button
              type="button"
              title="Keep the status. The flag stays; the question comes back only when another sub-task gets blocked."
              onClick={() => {
                void storyUpdates.answerBlockedNo(task.id, blockedKeys).then((result) => {
                  if (!result.ok) window.alert(result.error);
                });
              }}
            >
              No
            </button>
          </div>
        ) : null}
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
              const chipClass = `subtask-status-chip ${chip.status ? statusChipClass(chip.status) : "status-chip-default"}${chip.other ? " subtask-status-chip-other" : ""}`;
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
                const thursdayLabel = thursdayReleaseChipLabel(computed.thursdayReleaseScope, weekdayName(lastWorkingWeekday(config)));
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
            <EstimateCells inline task={task} phaseClass={phaseClass} ctx={ctx} />
          </div>
        </td>
      </tr>
    ) : null}
    </Fragment>
  );
}
