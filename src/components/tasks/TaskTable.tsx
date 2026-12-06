"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { format } from "date-fns";
import { useSession } from "next-auth/react";
import {
  getProductionReleaseDateFrom,
} from "@/lib/scheduler/calendar";
import { sessionCapabilities } from "@/lib/access/control";
import { isJiraStoryLink, buildJiraIssueBrowseUrl, parseJiraIssueKey } from "@/lib/integrations/jira/issueKey";
import { listBoardOpenSprints, partitionJiraSprintAdd, partitionJiraSprintClear, taskMatchesJiraSprintFilter, type JiraSprintFilter } from "@/lib/integrations/jira/jiraSprint";
import { buildSubtaskStatusChips } from "@/lib/integrations/jira/subtaskStatusChips";
import { safeStoryHref } from "@/lib/ui/safeStoryHref";
import { issueTypeChipClass } from "@/lib/ui/issueTypeChip";
import {
  buildIssueTypeFilterOptions,
  effectiveIssueType,
  isParentlessPlannerTask,
  isStandaloneIssueType,
  taskMatchesIssueTypeFilter,
} from "@/lib/planner/taskIssueFilters";
import { isTaskEligibleForJiraPull, isTaskEligibleForJiraSync, listBulkSyncLeftOutStories, resolveTaskForJiraSync } from "@/lib/integrations/jira/syncEligibility";
import {
  JIRA_NEEDS_PUSH_TAG,
  JIRA_SYNC_ADDED_TAG,
  withoutLegacyNeedsPushTag,
} from "@/lib/integrations/jira/jiraSyncTag";
import {
  buildRevertToJiraPatch,
  formatJiraPendingChangesHint,
  formatRevertToJiraHint,
  listJiraPendingChanges,
  type JiraPendingChange,
} from "@/lib/integrations/jira/syncedFields";
import type { RemoteChangedTask } from "@/lib/integrations/jira/remoteChanges";
import {
  PULL_SUGGEST_INTERVAL_MS,
  storiesSafeToSuggestPull,
  tasksEligibleForPullSuggestion,
  tasksForSuggestedPull,
  type PullSuggestStory,
} from "@/lib/integrations/jira/suggestPull";
import { getPlannerServerReadySquadId, subscribePlannerServerReady } from "@/lib/planner/plannerServerReady";
import { formatBulkSyncConfirmMessage, formatBulkSyncSummaryModel, bulkSyncHasActionErrors, type BulkSyncTaskResult } from "@/lib/integrations/jira/bulkSyncMessages";
import { formatJiraStatusJumpWarning, jiraStatusJump } from "@/lib/integrations/jira/statusWalk";
import {
  formatBulkPullConfirmMessage,
  formatBulkPullSummaryModel,
  withDiscoverWarning,
  bulkPullHasActionErrors,
  type BulkPullTaskResult,
} from "@/lib/integrations/jira/bulkPullMessages";
import { isActionFailureMessage, appendSummaryGroups, buildBulkSummaryResult, emphasizeMessage } from "@/lib/integrations/jira/bulkNotificationFormat";
import { getCurrentStoryPhase, getStatusPhase, type StoryPhase } from "@/lib/scheduler/currentPhase";
import { effectiveMobileHours, mobileAppLabel } from "@/lib/scheduler/mobilePlatform";
import { storyPhasePlanFromTask } from "@/lib/scheduler/storyTimelineEntries";
import { getTasksNeedingRemark } from "@/lib/planner/pendingMarkProgress";
import { copySelectedStoriesToClipboard } from "@/lib/planner/copySelectedStories";
import {
  sortTasksByFrozenOrder,
  sortTasksForDashboard,
  type DashboardSortMode,
} from "@/lib/planner/dashboardTaskOrder";
import { isOwnerPmStory } from "@/lib/planner/pmStoryFlag";
import {
  buildOwnerPeopleMatchSet,
  isOwnerPeopleMatch,
  listOwnerPeopleGroups,
  taskMatchesOwnerBuckets,
  type OwnerBucket,
} from "@/lib/planner/ownerPeopleFilter";
import { buildTaskDetailsSummaryChips, buildTaskDetailsSummaryRows } from "@/lib/planner/taskDetailsSummary";
import { taskMatchesBoardSearch } from "@/lib/planner/boardSearch";
import {
  ACTIONS_MENU_PULL_HOVER,
  ACTIONS_MENU_PUSH_HOVER,
  ADD_SINGULAR_HINT,
  BULK_INSERT_HINT,
  JIRA_SPRINT_ACTION_HINT,
  PUSH_CREATES_NOTE,
  SPRINT_FILTER_ALL_HINT,
  SPRINT_FILTER_NONE_HINT,
  SPRINT_FILTER_OPEN_HINT,
  SPRINT_FILTER_SUBTITLE,
  STORY_LINK_HINT,
  TASKS_MENU_NOTE,
  ZERO_HOUR_TICKETS_HINT,
} from "@/lib/planner/jiraTaskFlowCopy";
import { gatherZeroHourTickets } from "@/lib/planner/zeroHourTickets";
import { buildReleaseGroupColorMap } from "@/lib/planner/releaseGroupColors";
import { savePlannerAfterJiraSync, type PlannerSaveResult } from "@/lib/planner/flushPlannerState";
import { mapWithConcurrency } from "@/lib/async/mapWithConcurrency";
import { usePlannerSaveStore } from "@/store/usePlannerSaveStore";
import {
  matchResourceByAssigneeLabel,
  peopleFromResources,
  resourceDisplayName,
  isBlockedEngineeringAssignee,
  formatSubtaskAssigneesOutsideRole,
  subtaskAssigneesOutsideRole,
} from "@/lib/planner/resourceIdentity";
import { schedule } from "@/lib/scheduler/engine";
import {
  thursdayReleaseChipLabel,
  type MobileAppFlag,
  type Resource,
  type Task,
  type TaskReplanStep,
} from "@/lib/scheduler/types";
import { ResourceInsightModal } from "@/components/resources/ResourceInsightModal";
import { NumberStepper } from "@/components/common/NumberStepper";
import { OrderInput } from "@/components/common/OrderInput";
import { BulkAddTasksModal } from "@/components/tasks/BulkAddTasksModal";
import { AddTaskModal } from "@/components/tasks/AddTaskModal";
import { BulkAssigneesModal, type BulkAssigneesReason } from "@/components/tasks/BulkAssigneesModal";
import { GroupStoriesModal } from "@/components/tasks/GroupStoriesModal";
import { BulkStatusModal } from "@/components/tasks/BulkStatusModal";
import { JiraSprintChoiceModal, type JiraSprintChoice } from "@/components/tasks/JiraSprintChoiceModal";
import { StoryCommentsModal } from "@/components/tasks/StoryCommentsModal";
import { prefetchStoryComments } from "@/components/tasks/storyCommentsCache";
import { normalizeReleaseGroup } from "@/lib/scheduler/releaseGroups";
import { hasMissingAssignees } from "@/lib/planner/bulkAssignees";
import { StoryLinkWithPreview } from "@/components/tasks/StoryLinkWithPreview";
import { MobileStartDateModal } from "@/components/tasks/MobileStartDateModal";
import { ReleaseGroupInput } from "@/components/tasks/ReleaseGroupInput";
import { markProgressTaskIds } from "@/lib/planner/markProgressScope";
import { MarkProgressDialog } from "@/components/tasks/MarkProgressDialog";
import { ZeroHourTicketsDialog } from "@/components/tasks/ZeroHourTicketsDialog";
import { JiraPullSuggestBanner } from "@/components/sync/JiraPullSuggestBanner";
import { JiraSyncBanner } from "@/components/sync/JiraSyncBanner";
import { JiraSyncLoadingScreen } from "@/components/sync/JiraSyncLoadingScreen";
import {
  JiraPushConflictDialog,
  type JiraPushConflictChoice,
  type JiraPushConflictStory,
} from "@/components/sync/JiraPushConflictDialog";
import { JiraPushConfirmDialog } from "@/components/sync/JiraPushConfirmDialog";
import { StoryPhaseFlow } from "@/components/timeline/StoryPhaseFlow";
import { activeSprintTasks } from "@/store/taskRules";
import { taskStatuses, usePlannerStore } from "@/store/usePlannerStore";
import { useJiraSyncStore } from "@/store/useJiraSyncStore";
import {
  DEFAULT_TASK_STATUS,
  buildStatusFilterOptions,
  defaultVisibleStatusFilter,
  isDiscopedTaskStatus,
  isExcludedFromSchedule,
  isHiddenByDefaultStatusFilter,
  noReleaseDateLabel,
  statusChipClass,
  statusFilterClass,
  statusRowClass,
} from "@/lib/scheduler/taskStatus";

const fmt = (date: Date | null) => (date ? format(date, "EEE dd MMM, hh:mm a") : "-");
const fmtDateOnly = (date: Date) => format(date, "EEE dd MMM");
const fmtTimeOnly = (date: Date) => format(date, "hh:mm a");

const toggleName = (items: string[], value: string) =>
  items.includes(value) ? items.filter((item) => item !== value) : [...items, value];
const clampHours = (value: number) => Math.max(0, Math.min(80, Number.isFinite(value) ? value : 0));
const assigneeLabel = (name: string, resources: Resource[]) => {
  const matched = matchResourceByAssigneeLabel(name, resources);
  return matched ? resourceDisplayName(matched) : name;
};
const openAssigneeInsight = (
  name: string,
  resources: Resource[],
  setInsightResourceName: (value: string | null) => void,
) => {
  const matched = matchResourceByAssigneeLabel(name, resources);
  setInsightResourceName(matched?.name ?? name);
};
const totalEffortHours = (task: Task) =>
  task.beHours +
  task.feHours +
  effectiveMobileHours(task) +
  task.integrationHours +
  task.qcHours +
  (task.bufferHours ?? 0);

const canCalculateRelease = (task: Task) =>
  !isExcludedFromSchedule(task.status) &&
  (task.feHours > 0 ||
    task.beHours > 0 ||
    effectiveMobileHours(task) > 0 ||
    task.integrationHours > 0 ||
    task.qcHours > 0 ||
    (task.bufferHours ?? 0) > 0);

const defaultVisibleStatuses = defaultVisibleStatusFilter(taskStatuses);
const developmentHours = (task: Task) =>
  task.beHours + task.feHours + effectiveMobileHours(task) + task.integrationHours;
const replanStepOptions: { value: Exclude<TaskReplanStep, "Buffer">; label: string; hint: string }[] = [
  { value: "Start", label: "Start", hint: "Replan from the beginning." },
  { value: "FE", label: "FE", hint: "Treat BE as completed." },
  { value: "Integration", label: "Integration", hint: "Treat FE and BE as completed." },
  { value: "QC", label: "QC", hint: "Treat FE, BE, and Integration as completed." },
];

const replanStepSelectValue = (step: TaskReplanStep | null | undefined): Exclude<TaskReplanStep, "Buffer"> => {
  if (step === "FE" || step === "Integration" || step === "QC") {
    return step;
  }
  if (step === "Buffer") {
    return "QC";
  }
  return "Start";
};

const storyHref = safeStoryHref;

const storyDisplayName = (task: Pick<Task, "id" | "storyName" | "storyLink">) => {
  const name = (task.storyName ?? "").trim();
  if (name) return name;
  const issueKey = parseJiraIssueKey(task.storyLink);
  if (issueKey) return issueKey;
  const link = task.storyLink.trim();
  if (link) return link;
  return "Untitled story";
};

const RELEASE_GROUP_HELP =
  "Release group: stories with the same name share UAT and production release dates (case-sensitive). Use for bundles that must ship together.";

const splitTodoLines = (raw: string | undefined) =>
  (raw ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
const formatTagLabel = (tag: string) => tag.trim().split(/\s+/).join(" - ");

/** Latest of last pull / last push as "dd MMM HH:mm", or null when the story never synced. */
const lastJiraSyncLabel = (task: Task): string | null => {
  const times = [task.jira?.lastPushedAt, task.jira?.lastPulledAt]
    .map((value) => (value ? Date.parse(value) : Number.NaN))
    .filter(Number.isFinite);
  return times.length > 0 ? format(new Date(Math.max(...times)), "dd MMM HH:mm") : null;
};

/** Stable key of a story's pending changes (detects edits made during this session). */
const pendingChangesSignature = (changes: JiraPendingChange[] | undefined): string =>
  (changes ?? []).map((change) => `${change.field}:${change.to}`).join("|");

const toolbarTriggerClass = (active: boolean, extraClass = "") =>
  ["toolbar-strip-btn", "inline-flex", "items-center", "gap-1.5", active ? "toolbar-strip-btn-active" : "", extraClass]
    .filter(Boolean)
    .join(" ");

function ToolbarMenuChevron({ open }: { open: boolean }) {
  return (
    <span className="toolbar-strip-btn-chevron" aria-hidden>
      {open ? "▴" : "▾"}
    </span>
  );
}

function ToolbarDropdownHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="toolbar-dropdown-header">
      <div className="toolbar-dropdown-title">{title}</div>
      {subtitle ? <div className="toolbar-dropdown-subtitle">{subtitle}</div> : null}
    </div>
  );
}

type TableHeaderToggleProps = {
  expanded: boolean;
  disabled: boolean;
  label: string;
  title: string;
  onToggle: () => void;
};

/**
 * Show/hide pill placed above a table header label (e.g. estimations, subtask statuses).
 * @param expanded - Whether the controlled content is currently visible (flips the chevron).
 * @param disabled - Blocks the toggle when there is nothing to show.
 * @param label - Button text for the current state.
 * @param title - Hover hint for the current state.
 * @param onToggle - Called on click; the caller flips its own visibility state.
 */
function TableHeaderToggle({ expanded, disabled, label, title, onToggle }: TableHeaderToggleProps) {
  return (
    <button
      type="button"
      className="table-header-toggle"
      disabled={disabled}
      aria-expanded={expanded}
      title={title}
      onClick={onToggle}
    >
      <span>{label}</span>
      <span className="table-header-toggle-chevron" aria-hidden>
        ▾
      </span>
    </button>
  );
}

type DetailsCornerToggleProps = {
  expanded: boolean;
  storyLabel: string;
  onToggle: () => void;
};

/**
 * Corner pill that opens (pencil ▾) or closes (▴) one story's estimates editor below the row.
 * @param expanded - Whether the story's estimates editor is open.
 * @param storyLabel - Story name used in the accessible label.
 * @param onToggle - Flips the story's expanded state.
 */
function DetailsCornerToggle({ expanded, storyLabel, onToggle }: DetailsCornerToggleProps) {
  return (
    <button
      type="button"
      className={`details-corner-toggle${expanded ? " details-corner-toggle-open" : ""}`}
      aria-expanded={expanded}
      aria-label={`${expanded ? "Close" : "Edit"} estimates for ${storyLabel}`}
      title={
        expanded
          ? "Close the estimates editor for this story"
          : "Edit this story's estimates — opens hours, people and buffer for BE / FE / Mobile / QC / PM below the row"
      }
      onClick={onToggle}
    >
      {expanded ? null : (
        <svg viewBox="0 0 16 16" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <path d="M11 2.5l2.5 2.5L6 12.5H3.5V10z" strokeLinejoin="round" />
        </svg>
      )}
      <span aria-hidden className="text-[9px] leading-none">{expanded ? "▴" : "▾"}</span>
    </button>
  );
}

/**
 * Hover text for an assignee picker trigger: who is assigned, or what to pick when empty.
 * @param roleLabel - Plural role name shown in the hint, e.g. "backend developers".
 * @param names - Currently assigned names.
 */
const assigneePickerHint = (roleLabel: string, names: readonly string[] | null | undefined): string =>
  names && names.length > 0 ? `Assigned: ${names.join(", ")} — click to change` : `Choose ${roleLabel}`;

type EstimateCellProps = {
  inline: boolean;
  className: string;
  children: ReactNode;
};

/**
 * One estimation block (e.g. Backend): a table cell while the estimation columns are open,
 * or a grid item in the single-story panel row (same column widths, other rows unchanged).
 * @param inline - Render as a panel grid item instead of a table cell.
 * @param className - Table cell classes used in column mode.
 * @param children - Block content (phase box with hours and assignees).
 */
function EstimateCell({ inline, className, children }: EstimateCellProps) {
  if (inline) {
    return <div className="task-details-panel-item">{children}</div>;
  }
  return <td className={className}>{children}</td>;
}
type AssigneePickerKind = "be" | "fe" | "android" | "ios" | "int" | "qc" | "pm" | "status";

type AssigneePickerOpen = {
  taskId: string;
  kind: AssigneePickerKind;
  trigger: HTMLElement;
} | null;

/** Stories pulled/pushed at the same time — small enough to stay under Jira rate limits. */
const JIRA_SYNC_CONCURRENCY = 3;

/**
 * Banner line when saving after a Jira pull/push did not go through.
 * @param result - Save outcome (conflict = another save won even after merging).
 * @param subject - What is on screen but unsaved ("pull results" / "changes").
 */
const jiraSyncSaveFailureMessage = (result: PlannerSaveResult, subject: string): string =>
  result === "conflict"
    ? `Planner save failed — someone else saved this planner at the same time; ${subject} are on screen but not saved. Click Reload in the sidebar, then run the Jira action again`
    : `Planner save failed — ${subject} are on screen but not saved; wait before refreshing`;

/** Backend → PM/Buffer estimation columns shown when Details is expanded (widths as % of the table). */
const DETAILS_ESTIMATE_COLUMNS = [
  { key: "be", widthPercent: 7 },
  { key: "fe", widthPercent: 7 },
  { key: "mobile", widthPercent: 15 },
  { key: "integration", widthPercent: 8 },
  { key: "qc", widthPercent: 7 },
  { key: "pm-buffer", widthPercent: 8 },
] as const;

const DETAILS_ESTIMATE_GRID_TEMPLATE = DETAILS_ESTIMATE_COLUMNS.map((column) => `${column.widthPercent}fr`).join(" ");
const DETAILS_ESTIMATE_TOTAL_PERCENT = DETAILS_ESTIMATE_COLUMNS.reduce((sum, column) => sum + column.widthPercent, 0);
const JIRA_RETRY_DELAY_MS = 1500;
const COMMENTS_PREFETCH_DELAY_MS = 200;

/**
 * Send a request and retry it once after a short delay on a network error or 5xx
 * (e.g. the database was waking up). Only use for idempotent calls such as Jira pull.
 * @param send - Builds and sends a fresh request each time.
 * @returns The first non-5xx response, or the retry's response.
 */
const fetchWithOneRetry = async (send: () => Promise<Response>): Promise<Response> => {
  try {
    const response = await send();
    if (response.status < 500) return response;
  } catch {
    // Network error: fall through to the single retry.
  }
  await new Promise((resolve) => setTimeout(resolve, JIRA_RETRY_DELAY_MS));
  return send();
};

/**
 * Parse a JSON response body without throwing when the server returned a non-JSON error page.
 * @returns The parsed body, or an empty object when the body is not JSON.
 */
const readJsonBody = async <T extends object>(response: Response): Promise<Partial<T>> => {
  try {
    return (await response.json()) as Partial<T>;
  } catch {
    return {};
  }
};

/**
 * Story-level error shown when a Jira pull/push request failed without a server message.
 * @param action - "Pull" or "Push".
 * @param status - HTTP status, or undefined when the server could not be reached.
 */
const jiraRequestFailureMessage = (action: "Pull" | "Push", status?: number): string => {
  if (status === undefined) return `${action} failed — could not reach the server; check your connection and try again`;
  if (status >= 500) return `${action} failed — the server or database was busy (HTTP ${status}); try again`;
  return `${action} failed (HTTP ${status})`;
};

type BulkStorySubmenu = "sprint" | "board";

function BulkMenuItem({
  className,
  disabled,
  title,
  onClick,
  glyph,
  children,
}: {
  className: string;
  disabled?: boolean;
  title: string;
  onClick: () => void;
  glyph: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-semibold disabled:opacity-45 ${className}`}
      disabled={disabled}
      title={title}
      onClick={onClick}
    >
      <span className="w-4 shrink-0 text-center text-[12px] leading-none" aria-hidden>
        {glyph}
      </span>
      <span className="min-w-0">{children}</span>
    </button>
  );
}

type DiscoveredBoardStory = {
  key: string;
  summary: string;
  storyLink: string;
  issueType?: string | null;
  isEmStory?: boolean;
  isPmStory?: boolean;
  feHours?: number;
  beHours?: number;
  qcHours?: number;
  androidHours?: number;
  iosHours?: number;
  feDevs?: string[];
  beDevs?: string[];
  qcs?: string[];
  androidDevs?: string[];
  iosDevs?: string[];
};

type PullSuggestModel = {
  changed: PullSuggestStory[];
  newStories: { key: string; summary: string }[];
};

/**
 * Search Jira for squad tickets that are not on the board yet.
 * Same search as Actions → Pull: open sprint, leftover open work, and EM tickets with no sprint.
 * @param squadId - Active squad.
 * @returns Stories to add, a warning, and an error when the search failed.
 */
const searchMissingJiraStories = async (
  squadId: string,
): Promise<{ stories: DiscoveredBoardStory[]; warning: string | null; error: string | null }> => {
  try {
    const response = await fetch("/api/integrations/jira/tasks/discover-em", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-squad-id": squadId },
      body: JSON.stringify({
        existingStoryLinks: usePlannerStore.getState().tasks.map((task) => task.storyLink),
        plannerResources: usePlannerStore.getState().resources.map((resource) => ({
          name: resource.name,
          type: resource.type,
        })),
      }),
    });
    const body = await readJsonBody<{
      error?: string;
      stories?: DiscoveredBoardStory[];
      warning?: string | null;
      truncated?: boolean;
    }>(response);
    if (!response.ok) {
      return {
        stories: [],
        warning: null,
        error: body.error ?? "Failed to search Jira for tickets that are not on the board.",
      };
    }
    const warning = [
      body.warning,
      body.truncated ? "Jira returned more than 200 matching stories — imported the first 200." : null,
    ]
      .filter(Boolean)
      .join(" ");
    return { stories: body.stories ?? [], warning: warning || null, error: null };
  } catch {
    return { stories: [], warning: null, error: "Failed to search Jira for tickets that are not on the board." };
  }
};

export function TaskTable() {
  const { data: session } = useSession();
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const hasHydrated = usePlannerStore((state) => state.hasHydrated);
  const role = session?.user?.role;
  const caps = sessionCapabilities(session, activeSquadId);
  const isEditor = Boolean(caps?.canWrite);
  const canManageSprintLifecycle = Boolean(caps?.canManageSprintLifecycle);
  const tasks = usePlannerStore((state) => state.tasks);
  const resources = usePlannerStore((state) => state.resources);
  const result = usePlannerStore((state) => state.result);
  const config = usePlannerStore((state) => state.config);
  const plannerMeta = usePlannerStore((state) => state.plannerMeta);
  const addTask = usePlannerStore((state) => state.addTask);
  const addTasks = usePlannerStore((state) => state.addTasks);
  const updateTask = usePlannerStore((state) => state.updateTask);
  const updateTasks = usePlannerStore((state) => state.updateTasks);
  const applyTaskPatches = usePlannerStore((state) => state.applyTaskPatches);
  const removeTask = usePlannerStore((state) => state.removeTask);
  const markProgressNow = usePlannerStore((state) => state.markProgressNow);
  const sprintBoardGeneration = usePlannerStore((state) => state.sprintBoardGeneration);
  const [insightResourceName, setInsightResourceName] = useState<string | null>(null);
  const [taskPendingDelete, setTaskPendingDelete] = useState<string | null>(null);
  const [taskTagModalId, setTaskTagModalId] = useState<string | null>(null);
  const [groupStoriesIds, setGroupStoriesIds] = useState<string[] | null>(null);
  const [bulkStatusIds, setBulkStatusIds] = useState<string[] | null>(null);
  const [jiraSprintChoices, setJiraSprintChoices] = useState<JiraSprintChoice[] | null>(null);
  const pendingJiraSprintAddTasks = useRef<
    Array<{ id: string; storyName: string; storyLink: string; jiraSprintState: string | null }>
  >([]);
  const [commentsTaskId, setCommentsTaskId] = useState<string | null>(null);
  const [taskTodoModalId, setTaskTodoModalId] = useState<string | null>(null);
  const [moStartDateModalId, setMoStartDateModalId] = useState<string | null>(null);
  const [isBulkAddOpen, setIsBulkAddOpen] = useState(false);
  const [isAddTaskOpen, setIsAddTaskOpen] = useState(false);
  const [bulkAssignees, setBulkAssignees] = useState<{
    taskIds: string[];
    reason: BulkAssigneesReason;
    openedAt: number;
  } | null>(null);
  const [tagInputDraft, setTagInputDraft] = useState("");
  const [todoModalDraft, setTodoModalDraft] = useState("");
  const linkInputsRef = useRef<Record<string, HTMLInputElement | null>>({});
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const sprintFilterRef = useRef<HTMLDivElement | null>(null);
  const statusFilterRef = useRef<HTMLDivElement | null>(null);
  const jiraSyncActive = useJiraSyncStore((state) => state.active);
  const jiraSyncMode = useJiraSyncStore((state) => state.mode);
  const jiraSyncPhase = useJiraSyncStore((state) => state.phase);
  const startJiraSync = useJiraSyncStore((state) => state.start);
  const markJiraRunning = useJiraSyncStore((state) => state.markRunning);
  const markJiraDone = useJiraSyncStore((state) => state.markDone);
  const setJiraSyncPhase = useJiraSyncStore((state) => state.setPhase);
  const finishJiraSync = useJiraSyncStore((state) => state.finish);
  const jiraSyncPreparing = useJiraSyncStore((state) => state.preparing);
  const setJiraSyncPreparing = useJiraSyncStore((state) => state.setPreparing);
  const [pushConflict, setPushConflict] = useState<{
    eligibleCount: number;
    changed: JiraPushConflictStory[];
    leftOut: ReturnType<typeof listBulkSyncLeftOutStories>;
    statusJump: string | null;
  } | null>(null);
  const pushConflictResolveRef = useRef<((choice: JiraPushConflictChoice) => void) | null>(null);
  const [pushConfirm, setPushConfirm] = useState<{ message: string; statusJump: string | null } | null>(null);
  const pushConfirmResolveRef = useRef<((confirmed: boolean) => void) | null>(null);
  const [pullSuggest, setPullSuggest] = useState<PullSuggestModel | null>(null);
  const [plannerReadySquadId, setPlannerReadySquadId] = useState(getPlannerServerReadySquadId);
  const pullSuggestRequestRef = useRef(0);
  const [isMarkingProgress, setIsMarkingProgress] = useState(false);
  const [markProgressOpen, setMarkProgressOpen] = useState(false);
  const [zeroHourOpen, setZeroHourOpen] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [expandedJiraTaskIds, setExpandedJiraTaskIds] = useState<string[]>([]);
  const [expandedDetailsTaskIds, setExpandedDetailsTaskIds] = useState<string[]>([]);
  const [detailsColumnsOpen, setDetailsColumnsOpen] = useState(false);
  const [subtaskStatusesVisible, setSubtaskStatusesVisible] = useState(false);
  const [expandedSubtaskTaskIds, setExpandedSubtaskTaskIds] = useState<string[]>([]);
  const [mobileOptionsOpen, setMobileOptionsOpen] = useState<{
    taskId: string;
    trigger: HTMLElement;
  } | null>(null);
  const mobileOptionsPanelRef = useRef<HTMLDivElement | null>(null);
  const [mobileOptionsPos, setMobileOptionsPos] = useState({ top: 0, left: 0, width: 260 });
  const [storyFieldsOpen, setStoryFieldsOpen] = useState<{ taskId: string; trigger: HTMLElement } | null>(null);
  const [storyFieldsDraft, setStoryFieldsDraft] = useState({ storyName: "", storyLink: "" });
  const storyFieldsDraftRef = useRef(storyFieldsDraft);
  storyFieldsDraftRef.current = storyFieldsDraft;
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  const storyFieldsMenuRef = useRef<HTMLFormElement | null>(null);
  const [storyFieldsMenuPos, setStoryFieldsMenuPos] = useState({ top: 0, left: 0, width: 248 });
  const [isBulkStoryMenuOpen, setIsBulkStoryMenuOpen] = useState(false);
  const [bulkStorySubmenu, setBulkStorySubmenu] = useState<BulkStorySubmenu | null>(null);
  const bulkStoryMenuRef = useRef<HTMLDivElement | null>(null);
  const bulkStoryMenuPanelRef = useRef<HTMLDivElement | null>(null);
  const bulkStoryButtonRef = useRef<HTMLButtonElement | null>(null);
  const [bulkStoryMenuPos, setBulkStoryMenuPos] = useState({ top: 0, left: 0 });
  const assigneePickerRef = useRef<HTMLDivElement | null>(null);
  const [assigneePickerOpen, setAssigneePickerOpen] = useState<AssigneePickerOpen>(null);
  const [assigneePickerPos, setAssigneePickerPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({
    top: 0,
    left: 0,
    width: 180,
    maxHeight: 240,
  });
  const [visibleStatuses, setVisibleStatuses] = useState<string[]>(defaultVisibleStatuses);
  const [jiraSprintFilter, setJiraSprintFilter] = useState<JiraSprintFilter>("open");
  const [ownerBuckets, setOwnerBuckets] = useState<OwnerBucket[]>([]);
  const [ownerPeople, setOwnerPeople] = useState<string[]>([]);
  const [squadPmNames, setSquadPmNames] = useState<string[]>([]);
  const [squadPmReady, setSquadPmReady] = useState(false);
  const [typeFilter, setTypeFilter] = useState<string[]>(() => buildIssueTypeFilterOptions([]));
  const [kindFilter, setKindFilter] = useState<"all" | "stories" | "standalone">("all");
  const [boardSearch, setBoardSearch] = useState("");
  const [dashboardSort, setDashboardSort] = useState<DashboardSortMode>("default");
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const [needsPushOnly, setNeedsPushOnly] = useState(false);
  const [typeFilterOpen, setTypeFilterOpen] = useState(false);
  const [ownerFilterOpen, setOwnerFilterOpen] = useState(false);
  const [kindFilterOpen, setKindFilterOpen] = useState(false);
  const [tasksMenuOpen, setTasksMenuOpen] = useState(false);
  const typeFilterRef = useRef<HTMLDivElement | null>(null);
  const ownerFilterRef = useRef<HTMLDivElement | null>(null);
  const kindFilterRef = useRef<HTMLDivElement | null>(null);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);
  const tasksMenuRef = useRef<HTMLDivElement | null>(null);
  /** Row order captured when Unpushed is turned on, so later edits do not jump the list. */
  const unpushedOrderRef = useRef<string[] | null>(null);
  const [isSprintFilterOpen, setIsSprintFilterOpen] = useState(false);
  const [isStatusFilterOpen, setIsStatusFilterOpen] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const lastHandledSprintBoardGeneration = useRef(0);

  useEffect(() => {
    if (sprintBoardGeneration === 0 || sprintBoardGeneration === lastHandledSprintBoardGeneration.current) {
      return;
    }
    lastHandledSprintBoardGeneration.current = sprintBoardGeneration;
    setJiraSprintFilter("open");
    setVisibleStatuses((current) => {
      const hasToDo = current.some((status) => status.trim().toLowerCase() === "to do");
      return hasToDo ? current : [...current, DEFAULT_TASK_STATUS];
    });
    setActionFeedback("New sprint started. All stories stayed on the board.");
  }, [sprintBoardGeneration]);

  useEffect(() => {
    if (!actionFeedback) {
      return;
    }
    const timer = window.setTimeout(() => setActionFeedback(null), 5000);
    return () => window.clearTimeout(timer);
  }, [actionFeedback]);

  useEffect(() => {
    if (!activeSquadId) {
      setSquadPmNames([]);
      setSquadPmReady(false);
      return;
    }
    let cancelled = false;
    const loadSquadPms = async () => {
      try {
        const response = await fetch(`/api/squad-pms?squadId=${encodeURIComponent(activeSquadId)}`, {
          headers: { "x-squad-id": activeSquadId },
          cache: "no-store",
        });
        if (cancelled) return;
        if (!response.ok) {
          setSquadPmNames([]);
          setSquadPmReady(false);
          return;
        }
        const body = (await response.json()) as {
          pmNames?: string[];
          pmAccountIds?: string[];
        };
        const names = Array.isArray(body.pmNames) ? body.pmNames : [];
        const accountIds = Array.isArray(body.pmAccountIds) ? body.pmAccountIds : [];
        setSquadPmNames(names);
        setSquadPmReady(names.length > 0 || accountIds.length > 0);
      } catch {
        if (!cancelled) {
          setSquadPmNames([]);
          setSquadPmReady(false);
        }
      }
    };
    void loadSquadPms();
    return () => {
      cancelled = true;
    };
  }, [activeSquadId]);

  const issueKeyFingerprint = useMemo(
    () =>
      tasks
        .map((task) => parseJiraIssueKey(task.storyLink))
        .filter((key): key is string => Boolean(key))
        .sort()
        .join(","),
    [tasks],
  );

  useEffect(() => {
    if (!activeSquadId || !issueKeyFingerprint) return;
    let cancelled = false;
    const refreshPmFlags = async () => {
      const issueKeys = issueKeyFingerprint.split(",").filter(Boolean);
      if (issueKeys.length === 0) return;
      try {
        const response = await fetch("/api/squad-pms/refresh", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-squad-id": activeSquadId,
          },
          body: JSON.stringify({ issueKeys }),
        });
        if (!response.ok || cancelled) return;
        const body = (await response.json()) as { flags?: Record<string, boolean> };
        const flags = body.flags ?? {};
        const { tasks: latest, updateTask: patchTask } = usePlannerStore.getState();
        for (const task of latest) {
          const key = parseJiraIssueKey(task.storyLink);
          if (!key || !Object.prototype.hasOwnProperty.call(flags, key)) continue;
          const next = Boolean(flags[key]);
          if (Boolean(task.isPmStory) !== next) {
            patchTask(task.id, { isPmStory: next });
          }
        }
      } catch {
        // Keep existing flags when Jira refresh is unavailable.
      }
    };
    void refreshPmFlags();
    return () => {
      cancelled = true;
    };
  }, [activeSquadId, issueKeyFingerprint]);

  const feOptions = resources.filter(
    (item) => item.type === "FE" && !isBlockedEngineeringAssignee(item.name, resources),
  );
  const beOptions = resources.filter(
    (item) => item.type === "BE" && !isBlockedEngineeringAssignee(item.name, resources),
  );
  const mobileOptions = resources.filter(
    (item) => item.type === "MO" && !isBlockedEngineeringAssignee(item.name, resources),
  );
  const qcOptions = resources.filter(
    (item) => item.type === "QC" && !isBlockedEngineeringAssignee(item.name, resources),
  );
  const pmOptions = resources.filter((item) => item.type === "PM");
  const activeTasks = useMemo(() => activeSprintTasks(tasks), [tasks]);
  const safeResult = useMemo(() => {
    if (result.tasks.length > 0 || tasks.length === 0) {
      return result;
    }
    return schedule(activeTasks, resources, config);
  }, [result, tasks, resources, config, activeTasks]);
  const taskResultMap = useMemo(() => new Map(safeResult.tasks.map((item) => [item.id, item])), [safeResult.tasks]);
  const pendingMarkProgressIds = useMemo(
    () => getTasksNeedingRemark(plannerMeta, activeTasks.map((task) => task.id)),
    [plannerMeta, activeTasks],
  );
  const markProgressCounts = useMemo(() => {
    const em = markProgressTaskIds(activeTasks, "em").length;
    const withTechnical = markProgressTaskIds(activeTasks, "em-and-technical").length;
    return { em, technical: withTechnical - em };
  }, [activeTasks]);
  const pendingJiraChangesById = useMemo(() => {
    const byId = new Map<string, JiraPendingChange[]>();
    for (const task of tasks) {
      const changes = listJiraPendingChanges(task);
      if (changes.length > 0) byId.set(task.id, changes);
    }
    return byId;
  }, [tasks]);
  const needsPushFilterActive = needsPushOnly;
  const anyEmStoryMarked = useMemo(() => tasks.some((task) => Boolean(task.isEmStory)), [tasks]);
  const anyPmStoryMarked = useMemo(
    () =>
      tasks.some(
        (task) => !task.isEmStory && isOwnerPmStory(task, squadPmNames, resources),
      ),
    [tasks, squadPmNames, resources],
  );
  const [selectedTimelineTaskId, setSelectedTimelineTaskId] = useState<string | null>(null);
  const selectedTimelineTask = useMemo(
    () => (selectedTimelineTaskId ? tasks.find((task) => task.id === selectedTimelineTaskId) ?? null : null),
    [tasks, selectedTimelineTaskId],
  );
  const selectedTimelineComputed = useMemo(
    () => (selectedTimelineTaskId ? taskResultMap.get(selectedTimelineTaskId) ?? null : null),
    [taskResultMap, selectedTimelineTaskId],
  );
  const selectedTimelineNoReleaseLabel = selectedTimelineTask
    ? noReleaseDateLabel(selectedTimelineTask.status)
    : null;
  const modalCurrentPhase = useMemo(
    () =>
      selectedTimelineComputed && selectedTimelineTask
        ? getCurrentStoryPhase({
            ...selectedTimelineComputed,
            replanFromStep: selectedTimelineTask.replanFromStep,
          })
        : "None",
    [selectedTimelineComputed, selectedTimelineTask],
  );
  const isUatTrackingEnabled = plannerMeta.uatTrackingEnabled;
  const tagModalTask = useMemo(() => tasks.find((t) => t.id === taskTagModalId) ?? null, [tasks, taskTagModalId]);
  const todoModalTask = useMemo(() => tasks.find((t) => t.id === taskTodoModalId) ?? null, [tasks, taskTodoModalId]);
  const moStartDateModalTask = useMemo(
    () => (moStartDateModalId ? tasks.find((t) => t.id === moStartDateModalId) ?? null : null),
    [tasks, moStartDateModalId],
  );
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedTimelineTaskId(null);
        setIsSprintFilterOpen(false);
        setIsStatusFilterOpen(false);
        setInsightResourceName(null);
        setTaskPendingDelete(null);
        setTaskTagModalId(null);
        setTaskTodoModalId(null);
        setMoStartDateModalId(null);
        setIsBulkAddOpen(false);
        setAssigneePickerOpen(null);
        setIsBulkStoryMenuOpen(false);
        setStoryFieldsOpen(null);
        setTypeFilterOpen(false);
        setOwnerFilterOpen(false);
        setKindFilterOpen(false);
        setIsSortMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (sprintFilterRef.current && !sprintFilterRef.current.contains(target)) {
        setIsSprintFilterOpen(false);
      }
      if (statusFilterRef.current && !statusFilterRef.current.contains(target)) {
        setIsStatusFilterOpen(false);
      }
      if (typeFilterRef.current && !typeFilterRef.current.contains(target)) {
        setTypeFilterOpen(false);
      }
      if (ownerFilterRef.current && !ownerFilterRef.current.contains(target)) {
        setOwnerFilterOpen(false);
      }
      if (kindFilterRef.current && !kindFilterRef.current.contains(target)) {
        setKindFilterOpen(false);
      }
      if (sortMenuRef.current && !sortMenuRef.current.contains(target)) {
        setIsSortMenuOpen(false);
      }
      if (tasksMenuRef.current && !tasksMenuRef.current.contains(target)) {
        setTasksMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  const closeOtherFilterMenus = useCallback((keep: "sprint" | "status" | "type" | "owner" | "kind" | "sort") => {
    if (keep !== "sprint") setIsSprintFilterOpen(false);
    if (keep !== "status") setIsStatusFilterOpen(false);
    if (keep !== "type") setTypeFilterOpen(false);
    if (keep !== "owner") setOwnerFilterOpen(false);
    if (keep !== "kind") setKindFilterOpen(false);
    if (keep !== "sort") setIsSortMenuOpen(false);
    setTasksMenuOpen(false);
  }, []);

  const handleAddTask = useCallback(() => {
    if (!isEditor) return;
    setTasksMenuOpen(false);
    setIsAddTaskOpen(true);
  }, [isEditor]);

  const confirmAddTask = (choice: { issueType: string; sprint: { jiraSprintId: number; jiraSprintName: string } | null }) => {
    if (!visibleStatuses.includes(DEFAULT_TASK_STATUS)) {
      setVisibleStatuses((current) => [...current, DEFAULT_TASK_STATUS]);
    }
    const sprintState = choice.sprint ? "active" : "none";
    const id = addTask({
      issueType: choice.issueType,
      jiraSprintId: choice.sprint?.jiraSprintId ?? null,
      jiraSprintName: choice.sprint?.jiraSprintName ?? null,
      jiraSprintState: sprintState,
    });
    setJiraSprintFilter(sprintState === "active" ? "open" : "none");
    const typeName = effectiveIssueType(choice.issueType);
    setTypeFilter((current) =>
      current.some((type) => type.trim().toLowerCase() === typeName.toLowerCase()) ? current : [...current, typeName],
    );
    if (kindFilter === "stories") setKindFilter("all");
    if (needsPushOnly) setNeedsPushOnly(false);
    if (boardSearch.trim()) setBoardSearch("");
    const teamNames = new Set(listOwnerPeopleGroups("team", resources).flatMap((group) => group.names));
    const newTaskHidden =
      ownerBuckets.length > 0 &&
      !(ownerBuckets.includes("team") && ownerPeople.every((name) => !teamNames.has(name)));
    if (newTaskHidden) {
      setOwnerBuckets([]);
      setOwnerPeople([]);
    }
    setFocusTaskId(id);
    setIsAddTaskOpen(false);
    setActionFeedback(
      choice.sprint
        ? `Added a ${typeName} on the ${choice.sprint.jiraSprintName} view. Paste its Jira link to sync it.`
        : `Added a ${typeName} with no sprint. Paste its Jira link to sync it, or pull tickets assigned to the EM.`,
    );
  };

  /**
   * Open the bulk assignee editor for the given stories (display order is kept).
   * @param taskIds - Stories to edit.
   * @param reason - Why it opened; drives the intro text.
   */
  const openBulkAssignees = (taskIds: string[], reason: BulkAssigneesReason) => {
    if (!isEditor || taskIds.length === 0) return;
    setTasksMenuOpen(false);
    setBulkAssignees({ taskIds, reason, openedAt: Date.now() });
  };

  /**
   * Auto-open the editor after stories were added, only when at least one of them still misses
   * a developer or QC. Reads the store directly because the new tasks are not in this render yet.
   * @param newTaskIds - Ids returned by `addTasks`.
   * @param reason - "added" for Bulk insertion / Import, "jira" for a Jira pull.
   */
  const openBulkAssigneesForNewTasks = (newTaskIds: string[], reason: BulkAssigneesReason) => {
    if (newTaskIds.length === 0) return;
    const newIdSet = new Set(newTaskIds);
    const needsPeople = usePlannerStore
      .getState()
      .tasks.some((task) => newIdSet.has(task.id) && hasMissingAssignees(task));
    if (needsPeople) {
      openBulkAssignees(newTaskIds, reason);
    }
  };

  const teamPeopleGroups = useMemo(() => listOwnerPeopleGroups("team", resources), [resources]);
  const pmPeopleGroups = useMemo(() => listOwnerPeopleGroups("pm", resources), [resources]);
  const teamRosterNames = useMemo(
    () => new Set(teamPeopleGroups.flatMap((group) => group.names)),
    [teamPeopleGroups],
  );
  const pmRosterNames = useMemo(
    () => new Set(pmPeopleGroups.flatMap((group) => group.names)),
    [pmPeopleGroups],
  );
  // Ignore picks that are no longer on this squad's roster (renamed, removed, or squad switched).
  const pickedTeamPeople = useMemo(
    () => (ownerBuckets.includes("team") ? ownerPeople.filter((name) => teamRosterNames.has(name)) : []),
    [ownerBuckets, ownerPeople, teamRosterNames],
  );
  const pickedPmPeople = useMemo(
    () => (ownerBuckets.includes("pm") ? ownerPeople.filter((name) => pmRosterNames.has(name)) : []),
    [ownerBuckets, ownerPeople, pmRosterNames],
  );
  const pickedOwnerPeople = useMemo(
    () => [...pickedTeamPeople, ...pickedPmPeople],
    [pickedTeamPeople, pickedPmPeople],
  );
  const teamPeopleMatchSet = useMemo(
    () => buildOwnerPeopleMatchSet(pickedTeamPeople, resources),
    [pickedTeamPeople, resources],
  );
  const pmPeopleMatchSet = useMemo(
    () => buildOwnerPeopleMatchSet(pickedPmPeople, resources),
    [pickedPmPeople, resources],
  );
  const ownerPeopleMatchSet = useMemo(
    () => buildOwnerPeopleMatchSet(pickedOwnerPeople, resources),
    [pickedOwnerPeople, resources],
  );
  const ownerBucketSet = useMemo(() => new Set(ownerBuckets), [ownerBuckets]);
  const ownerBucketLabel = (["em", "team", "pm"] as const)
    .filter((bucket) => ownerBuckets.includes(bucket))
    .map((bucket) => (bucket === "em" ? "EM" : bucket === "team" ? "Team" : "PM"))
    .join("·");
  const ownerFilterSummary =
    ownerBuckets.length === 0
      ? ""
      : pickedOwnerPeople.length === 1
        ? pickedOwnerPeople[0].split(/\s+/)[0]
        : pickedOwnerPeople.length > 1
          ? `${ownerBucketLabel}·${pickedOwnerPeople.length}`
          : ownerBucketLabel;
  const ownerFilterHint =
    ownerBuckets.length === 0
      ? "Tick EM, Team, and PM together. All clears them."
      : pickedOwnerPeople.length > 0
        ? `Jira work assigned to:\n${pickedOwnerPeople.join("\n")}`
        : `Owner: ${ownerBucketLabel}`;
  const clearOwnerFilter = () => {
    setOwnerBuckets([]);
    setOwnerPeople([]);
  };
  const toggleOwnerBucket = (bucket: OwnerBucket) => {
    if (ownerBuckets.includes(bucket)) {
      setOwnerBuckets(ownerBuckets.filter((item) => item !== bucket));
      const roster = bucket === "team" ? teamRosterNames : bucket === "pm" ? pmRosterNames : null;
      if (roster) setOwnerPeople((people) => people.filter((name) => !roster.has(name)));
      return;
    }
    const next = [...ownerBuckets, bucket];
    if (next.length === 3 && pickedOwnerPeople.length === 0) {
      clearOwnerFilter();
      return;
    }
    setOwnerBuckets(next);
  };
  const clearScopePeople = (bucket: "team" | "pm") => {
    const roster = bucket === "team" ? teamRosterNames : pmRosterNames;
    setOwnerPeople((people) => people.filter((name) => !roster.has(name)));
  };
  const toggleOwnerPerson = (name: string) =>
    setOwnerPeople((current) =>
      current.includes(name) ? current.filter((picked) => picked !== name) : [...current, name],
    );
  const assigneeTagClass = (name: string) =>
    isOwnerPeopleMatch(name, ownerPeopleMatchSet)
      ? "assignee-selected-tag assignee-selected-tag-match"
      : "assignee-selected-tag";
  const kindFilterSummary =
    kindFilter === "stories" ? "Stories" : kindFilter === "standalone" ? "Standalone" : "";

  const statusFilterOptions = useMemo(
    () => buildStatusFilterOptions(taskStatuses, tasks.map((task) => task.status)),
    [tasks],
  );
  const defaultVisibleStatusOptions = useMemo(
    () => defaultVisibleStatusFilter(statusFilterOptions),
    [statusFilterOptions],
  );
  const typeFilterOptions = useMemo(
    () => buildIssueTypeFilterOptions(tasks.map((task) => task.issueType)),
    [tasks],
  );

  // Include unknown Jira statuses from tasks so they are not permanently hidden.
  useEffect(() => {
    setVisibleStatuses((current) => {
      if (current.length === 0) {
        return current;
      }
      const currentKeys = new Set(current.map((status) => status.trim().toLowerCase()));
      const knownKeys = new Set(taskStatuses.map((status) => status.trim().toLowerCase()));
      const toAdd = statusFilterOptions.filter((status) => {
        const key = status.trim().toLowerCase();
        if (currentKeys.has(key) || knownKeys.has(key)) {
          return false;
        }
        return !isHiddenByDefaultStatusFilter(status);
      });
      return toAdd.length === 0 ? current : [...current, ...toAdd];
    });
  }, [statusFilterOptions]);

  // Keep newly seen issue types selected when the filter is not cleared.
  useEffect(() => {
    setTypeFilter((current) => {
      if (current.length === 0) {
        return current;
      }
      const currentKeys = new Set(current.map((type) => type.trim().toLowerCase()));
      const toAdd = typeFilterOptions.filter((type) => !currentKeys.has(type.trim().toLowerCase()));
      return toAdd.length === 0 ? current : [...current, ...toAdd];
    });
  }, [typeFilterOptions]);

  const jiraSprintFilterSummary =
    jiraSprintFilter === "open" ? "Open" : jiraSprintFilter === "none" ? "None" : "All";
  const boardOpenSprints = useMemo(() => listBoardOpenSprints(tasks), [tasks]);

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

  const markProgressHoverHint = useMemo(() => {
    const pendingCount = pendingMarkProgressIds.size;
    if (pendingCount > 0) {
      const noun = pendingCount === 1 ? "story needs" : "stories need";
      return `${pendingCount} ${noun} remark. Use Mark Progress Now to refresh Cur UAT/Production dates for EM stories, and technical tasks if you include them.`;
    }
    if (isUatTrackingEnabled) {
      return "Replan EM stories from the current time. You can include technical tasks as well. Other stories keep their Cur dates.";
    }
    return "Start release tracking. Choose EM stories only, or EM stories and technical tasks.";
  }, [pendingMarkProgressIds.size, isUatTrackingEnabled]);

  useEffect(() => {
    if (!assigneePickerOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (assigneePickerRef.current?.contains(target)) {
        return;
      }
      if (assigneePickerOpen.trigger?.contains(target)) {
        return;
      }
      setAssigneePickerOpen(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [assigneePickerOpen]);

  useEffect(() => {
    if (!mobileOptionsOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (mobileOptionsPanelRef.current?.contains(target)) {
        return;
      }
      if (mobileOptionsOpen.trigger?.contains(target)) {
        return;
      }
      setMobileOptionsOpen(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [mobileOptionsOpen]);

  useEffect(() => {
    if (!mobileOptionsOpen?.trigger) {
      return;
    }
    const updatePosition = () => {
      const trigger = mobileOptionsOpen.trigger;
      if (!trigger?.isConnected) {
        setMobileOptionsOpen(null);
        return;
      }
      positionMobileOptions(trigger);
    };
    updatePosition();
    const frame = window.requestAnimationFrame(updatePosition);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [mobileOptionsOpen]);

  useEffect(() => {
    if (!assigneePickerOpen?.trigger) {
      return;
    }
    const updatePosition = () => {
      const trigger = assigneePickerOpen.trigger;
      if (!trigger?.isConnected) {
        setAssigneePickerOpen(null);
        return;
      }
      positionAssigneePicker(trigger);
    };
    updatePosition();
    const frame = window.requestAnimationFrame(updatePosition);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [assigneePickerOpen]);

  useEffect(() => {
    if (!isBulkStoryMenuOpen) setBulkStorySubmenu(null);
  }, [isBulkStoryMenuOpen]);

  useEffect(() => {
    if (!isBulkStoryMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (bulkStoryMenuRef.current?.contains(target) || bulkStoryMenuPanelRef.current?.contains(target)) {
        return;
      }
      setIsBulkStoryMenuOpen(false);
      setBulkStorySubmenu(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [isBulkStoryMenuOpen]);

  const commitOpenStoryFields = useCallback(
    (close: boolean) => {
      const openId = storyFieldsOpen?.taskId;
      if (!openId) return;
      const task = usePlannerStore.getState().tasks.find((item) => item.id === openId);
      const draft = storyFieldsDraftRef.current;
      if (task) {
        const patch: Partial<Task> = {};
        if ((task.storyName ?? "") !== draft.storyName) {
          patch.storyName = draft.storyName;
        }
        if (task.storyLink !== draft.storyLink) {
          patch.storyLink = draft.storyLink;
        }
        if (Object.keys(patch).length > 0) {
          updateTask(task.id, patch);
        }
      }
      if (close) {
        setStoryFieldsOpen(null);
      }
    },
    [storyFieldsOpen, updateTask],
  );

  useEffect(() => {
    if (!storyFieldsOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (storyFieldsMenuRef.current?.contains(target)) {
        return;
      }
      if (storyFieldsOpen.trigger?.isConnected && storyFieldsOpen.trigger.contains(target)) {
        return;
      }
      commitOpenStoryFields(true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setStoryFieldsOpen(null);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [storyFieldsOpen, commitOpenStoryFields]);

  useEffect(() => {
    if (!storyFieldsOpen?.trigger) {
      return;
    }
    const updatePosition = () => {
      const trigger = storyFieldsOpen.trigger;
      if (!trigger?.isConnected) {
        setStoryFieldsOpen(null);
        return;
      }
      const rect = trigger.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, 220), Math.min(248, window.innerWidth - 16));
      const menuHeight = storyFieldsMenuRef.current?.offsetHeight || 210;
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const spaceAbove = rect.top - 8;
      const placeBelow = spaceBelow >= 96 || spaceBelow >= spaceAbove;
      const top = placeBelow
        ? rect.bottom + 2
        : Math.max(8, rect.top - Math.min(menuHeight, spaceAbove) - 2);
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
      setStoryFieldsMenuPos({ top, left, width });
    };
    updatePosition();
    const frame = window.requestAnimationFrame(updatePosition);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [storyFieldsOpen]);

  useEffect(() => {
    if (!isBulkStoryMenuOpen || !bulkStoryButtonRef.current) {
      return;
    }
    const updatePosition = () => {
      const rect = bulkStoryButtonRef.current?.getBoundingClientRect();
      if (!rect) {
        return;
      }
      const menuWidth = 352;
      const menuHeight = 520;
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - menuWidth - 8);
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const top =
        spaceBelow >= menuHeight ? rect.bottom + 4 : Math.max(8, rect.top - menuHeight - 4);
      setBulkStoryMenuPos({ top, left });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isBulkStoryMenuOpen]);

  const positionAssigneePicker = (trigger: HTMLElement) => {
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(
      Math.max(rect.width, 152),
      Math.min(220, Math.max(152, window.innerWidth - 16)),
    );
    const gap = 2;
    const viewportPad = 8;
    const spaceBelow = window.innerHeight - rect.bottom - viewportPad;
    const spaceAbove = rect.top - viewportPad;
    const placeBelow = spaceBelow >= 96 || spaceBelow >= spaceAbove;
    const available = placeBelow ? spaceBelow : spaceAbove;
    const maxHeight = Math.max(72, Math.min(280, available));
    const left = Math.min(Math.max(viewportPad, rect.left), window.innerWidth - width - viewportPad);

    // Anchor above with `bottom` so short menus sit against the trigger (not maxHeight above it).
    if (placeBelow) {
      setAssigneePickerPos({
        top: rect.bottom + gap,
        bottom: undefined,
        left,
        width,
        maxHeight,
      });
      return;
    }
    setAssigneePickerPos({
      top: undefined,
      bottom: window.innerHeight - rect.top + gap,
      left,
      width,
      maxHeight,
    });
  };

  const toggleAssigneePicker = (
    taskId: string,
    kind: AssigneePickerKind,
    trigger: HTMLElement,
  ) => {
    setStoryFieldsOpen(null);
    setMobileOptionsOpen(null);
    if (assigneePickerOpen?.taskId === taskId && assigneePickerOpen?.kind === kind) {
      setAssigneePickerOpen(null);
      return;
    }
    positionAssigneePicker(trigger);
    setAssigneePickerOpen({ taskId, kind, trigger });
  };

  const renderTablePickerPortal = (
    taskId: string,
    kind: AssigneePickerKind,
    content: ReactNode,
    options?: { multiselectable?: boolean; ariaLabel?: string; statusPanel?: boolean },
  ) => {
    if (!assigneePickerOpen || assigneePickerOpen.taskId !== taskId || assigneePickerOpen.kind !== kind) {
      return null;
    }
    if (typeof document === "undefined") {
      return null;
    }
    return createPortal(
      <div
        ref={assigneePickerRef}
        className={
          options?.statusPanel
            ? "task-status-picker-panel task-status-picker-panel-portal"
            : "assignee-picker-panel assignee-picker-panel-portal"
        }
        role="listbox"
        aria-multiselectable={options?.multiselectable ? true : undefined}
        aria-label={options?.ariaLabel}
        style={{
          position: "fixed",
          top: assigneePickerPos.top,
          bottom: assigneePickerPos.bottom,
          left: assigneePickerPos.left,
          width: assigneePickerPos.width,
          maxHeight: assigneePickerPos.maxHeight,
          zIndex: 1000,
        }}
      >
        {content}
      </div>,
      document.body,
    );
  };

  const getTaskForJiraSync = (taskId: string): Task | null => {
    const fresh = usePlannerStore.getState().tasks.find((item) => item.id === taskId);
    if (!fresh) {
      return null;
    }
    return resolveTaskForJiraSync(fresh, linkInputsRef.current[taskId]?.value);
  };

  const plannerPeopleForJira = () => peopleFromResources(resources);

  const storyLabelForSync = (task: Task) => task.storyName.trim() || task.storyLink.trim() || task.id;

  const closeBulkStoryMenu = () => {
    setIsBulkStoryMenuOpen(false);
    setBulkStorySubmenu(null);
  };

  const toggleBulkStorySubmenu = (submenu: BulkStorySubmenu) => {
    setBulkStorySubmenu((current) => (current === submenu ? null : submenu));
  };

  /** Close the Actions menu first so the UI unlocks before confirms / long work. */
  const runAfterBulkMenuClose = (action: () => void | Promise<void>) => {
    closeBulkStoryMenu();
    window.setTimeout(() => {
      void action();
    }, 0);
  };

  /**
   * Pull stories from Jira one by one, apply patches, save the planner, and show the result banner.
   * Shared by Pull from Jira and the push dialog's "Pull first".
   * @param squadId - Active squad (sent as x-squad-id).
   * @param tasksToPull - Stories with a Jira link that are not Discoped.
   * @param options.skippedCount - Selected rows left out of the pull (summary only).
   * @param options.discoverWarning - Extra warning from EM discovery.
   * @param options.headlinePrefix - Line shown before the pull headline.
   * @param options.forceSave - Save even when no story pulled (e.g. stories were just imported).
   * @param options.addedTaskIds - Stories just imported from Jira (kept if the save has to merge with another save).
   * Side effects: updates tasks (adds Needs push when status came from subtasks) and saves planner state.
   */
  const runJiraPullForTasks = async (
    squadId: string,
    tasksToPull: Task[],
    options: {
      skippedCount: number;
      discoverWarning?: string | null;
      headlinePrefix?: string;
      forceSave?: boolean;
      addedTaskIds?: string[];
    },
  ) => {
    startJiraSync({
      mode: "pull",
      tasks: tasksToPull.map((task) => ({ taskId: task.id, storyName: storyLabelForSync(task) })),
    });

    const results: BulkPullTaskResult[] = [];
    const pulledPatches: Array<{ id: string; patch: Partial<Task> }> = [];
    let synced = 0;
    let failed = 0;
    const plannerPeople = plannerPeopleForJira();

    await mapWithConcurrency(tasksToPull, JIRA_SYNC_CONCURRENCY, async (task) => {
      markJiraRunning(task.id);
      try {
        const response = await fetchWithOneRetry(() =>
          fetch(`/api/integrations/jira/tasks/${encodeURIComponent(task.id)}/pull`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-squad-id": squadId,
            },
            body: JSON.stringify({ task, plannerPeople }),
          }),
        );
        const body = await readJsonBody<{
          error: string;
          patch: Partial<Task>;
          jira: Task["jira"];
          warnings: string[];
          statusFromChildren: BulkPullTaskResult["statusFromChildren"];
        }>(response);
        if (!response.ok) {
          failed += 1;
          const error = body.error ?? jiraRequestFailureMessage("Pull", response.status);
          markJiraDone({ taskId: task.id, ok: false, error });
          results.push({
            taskId: task.id,
            storyName: storyLabelForSync(task),
            ok: false,
            error,
          });
          return;
        }
        synced += 1;
        if (body.patch) {
          // Hours / assignees / status changes light Need remark; jira meta alone does not.
          // A child-driven status shows "Needs push" through jira.syncedFields, so the legacy tag is dropped.
          const currentTags = usePlannerStore.getState().tasks.find((item) => item.id === task.id)?.tags;
          const cleanedTags = withoutLegacyNeedsPushTag(currentTags);
          const patch: Partial<Task> =
            cleanedTags !== currentTags ? { ...body.patch, tags: cleanedTags } : body.patch;
          pulledPatches.push({ id: task.id, patch });
        }
        markJiraDone({ taskId: task.id, ok: true });
        results.push({
          taskId: task.id,
          storyName: storyLabelForSync(task),
          ok: true,
          patch: body.patch,
          jira: body.jira,
          warnings: body.warnings,
          statusFromChildren: body.statusFromChildren,
        });
      } catch {
        failed += 1;
        const error = jiraRequestFailureMessage("Pull");
        markJiraDone({ taskId: task.id, ok: false, error });
        results.push({
          taskId: task.id,
          storyName: storyLabelForSync(task),
          ok: false,
          error,
        });
      }
    });

    // One board recalculation for the whole pull instead of one per story.
    applyTaskPatches(pulledPatches);

    const pullPayload = { results, synced, failed, skipped: options.skippedCount };
    const summaryResult = withDiscoverWarning(
      formatBulkPullSummaryModel(pullPayload),
      options.discoverWarning,
      options.headlinePrefix,
    );
    if (synced > 0 || options.forceSave) {
      setJiraSyncPhase("saving");
      const pulledIds = results.filter((row) => row.ok).map((row) => row.taskId);
      const saveResult = await savePlannerAfterJiraSync(squadId, [...pulledIds, ...(options.addedTaskIds ?? [])]);
      if (saveResult !== "saved") {
        if (saveResult === "conflict") usePlannerSaveStore.getState().markConflict();
        const failedModel = appendSummaryGroups(summaryResult.model, [
          {
            severity: "error",
            segments: emphasizeMessage(jiraSyncSaveFailureMessage(saveResult, "pull results")),
            stories: [],
          },
        ]);
        const failedSummary = buildBulkSummaryResult(failedModel);
        finishJiraSync({
          summary: failedSummary.text,
          summaryModel: failedSummary.model,
          isError: true,
        });
        return;
      }
    }
    const hasActionErrors = bulkPullHasActionErrors(pullPayload);
    const hasSoftWarnings =
      Boolean(options.discoverWarning) ||
      results.some(
        (row) =>
          Boolean(row.statusFromChildren) ||
          (row.warnings ?? []).some((message) => !isActionFailureMessage(message)),
      );
    finishJiraSync({
      summary: summaryResult.text,
      summaryModel: summaryResult.model,
      isError: hasActionErrors,
      isWarning: !hasActionErrors && hasSoftWarnings,
    });
  };

  /** Open the push-conflict dialog and wait for Pull first / Push anyway / Cancel. */
  const askPushConflict = (
    eligibleCount: number,
    changed: JiraPushConflictStory[],
    leftOut: ReturnType<typeof listBulkSyncLeftOutStories>,
    statusJump: string | null,
  ): Promise<JiraPushConflictChoice> =>
    new Promise((resolve) => {
      pushConflictResolveRef.current = resolve;
      setPushConflict({ eligibleCount, changed, leftOut, statusJump });
    });

  const resolvePushConflict = (choice: JiraPushConflictChoice) => {
    pushConflictResolveRef.current?.(choice);
    pushConflictResolveRef.current = null;
    setPushConflict(null);
  };

  /** One confirm for the push and any status walk. */
  const askPushConfirm = (message: string, statusJump: string | null): Promise<boolean> =>
    new Promise((resolve) => {
      pushConfirmResolveRef.current = resolve;
      setPushConfirm({ message, statusJump });
    });

  const resolvePushConfirm = (confirmed: boolean) => {
    pushConfirmResolveRef.current?.(confirmed);
    pushConfirmResolveRef.current = null;
    setPushConfirm(null);
  };

  /**
   * Ask Jira which stories changed after our last pull/push.
   * @returns Changed stories, or null when the check failed (push can still continue after confirm).
   */
  const checkRemoteJiraChanges = async (squadId: string, tasksToCheck: Task[]): Promise<RemoteChangedTask[] | null> => {
    try {
      const response = await fetch("/api/integrations/jira/tasks/check-remote-changes", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-squad-id": squadId },
        body: JSON.stringify({
          tasks: tasksToCheck.map((task) => ({
            taskId: task.id,
            storyLink: task.storyLink,
            lastPulledAt: task.jira?.lastPulledAt ?? null,
            lastPushedAt: task.jira?.lastPushedAt ?? null,
          })),
        }),
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { changed?: RemoteChangedTask[] };
      return body.changed ?? [];
    } catch {
      return null;
    }
  };

  /**
   * Put the dashboard back on its usual filters: open sprint, default statuses, every type, all owners.
   */
  const restoreDefaultBoardFilters = () => {
    setIsSprintFilterOpen(false);
    setIsStatusFilterOpen(false);
    setTypeFilterOpen(false);
    setOwnerFilterOpen(false);
    setKindFilterOpen(false);
    setIsSortMenuOpen(false);
    setNeedsPushOnly(false);
    setJiraSprintFilter("open");
    setVisibleStatuses(defaultVisibleStatusOptions);
    setTypeFilter([...typeFilterOptions]);
    setOwnerBuckets([]);
    setOwnerPeople([]);
    setKindFilter("all");
    setBoardSearch("");
  };

  /**
   * Push stories to Jira: remote-change check → confirm / conflict dialog → push → save → summary banner.
   * Shared by Actions → Push to Jira and the row "Needs push" badge.
   * @param taskIds - Stories to push (non-eligible ones are reported as left out).
   */
  const pushTasksToJira = (taskIds: string[]) => {
    runAfterBulkMenuClose(async () => {
      if (!activeSquadId) {
        window.alert("Select a squad before syncing to Jira.");
        return;
      }

      const selectedTasksForSync = taskIds
        .map((taskId) => getTaskForJiraSync(taskId))
        .filter((task): task is Task => task !== null);

      const eligibleTasks = selectedTasksForSync.filter(isTaskEligibleForJiraSync);
      const discopedTasks = selectedTasksForSync.filter((task) => isDiscopedTaskStatus(task.status));
      const leftOutStories = listBulkSyncLeftOutStories(selectedTasksForSync);

      if (selectedTasksForSync.length === 0) {
        window.alert("Select one or more stories to push to Jira.");
        return;
      }
      if (eligibleTasks.length === 0) {
        window.alert(
          discopedTasks.length > 0
            ? "Discoped stories are not synced to Jira."
            : "No selected stories with a Jira link.",
        );
        return;
      }
      setJiraSyncPreparing({
        mode: "push",
        title: "Getting ready to push",
        detail: `Checking Jira for changes you haven't pulled on ${eligibleTasks.length === 1 ? "1 story" : `${eligibleTasks.length} stories`}…`,
      });
      let remoteChanges: RemoteChangedTask[] | null;
      try {
        remoteChanges = await checkRemoteJiraChanges(activeSquadId, eligibleTasks);
      } finally {
        setJiraSyncPreparing(null);
      }
      const statusJumpWarning = formatJiraStatusJumpWarning(
        eligibleTasks.flatMap((task) => {
          const fromStatus = task.jira?.syncedFields?.status ?? "";
          const jump = jiraStatusJump(fromStatus, task.status);
          return jump ? [{ storyName: storyLabelForSync(task), ...jump }] : [];
        }),
      );
      if (remoteChanges && remoteChanges.length > 0) {
        const taskById = new Map(eligibleTasks.map((task) => [task.id, task]));
        const changedStories: JiraPushConflictStory[] = remoteChanges.flatMap((change) => {
          const task = taskById.get(change.taskId);
          return task ? [{ ...change, storyName: storyLabelForSync(task) }] : [];
        });
        const choice = await askPushConflict(eligibleTasks.length, changedStories, leftOutStories, statusJumpWarning);
        if (choice === "cancel") return;
        if (choice === "pull") {
          const tasksToPull = changedStories
            .map((story) => taskById.get(story.taskId))
            .filter((task): task is Task => task != null && isTaskEligibleForJiraPull(task));
          await runJiraPullForTasks(activeSquadId, tasksToPull, {
            skippedCount: 0,
            headlinePrefix: "Pulled Jira changes before push — review and push again.",
          });
          return;
        }
      } else {
        const confirmMessage = [
          formatBulkSyncConfirmMessage(
            eligibleTasks.length,
            selectedTasksForSync.length,
            discopedTasks.length,
            leftOutStories,
          ),
          remoteChanges === null
            ? "Could not check Jira for newer changes. Pushing will overwrite anything changed in Jira since your last pull."
            : null,
        ]
          .filter(Boolean)
          .join("\n");
        const confirmed = await askPushConfirm(confirmMessage, statusJumpWarning);
        if (!confirmed) return;
      }

      startJiraSync({
        mode: "push",
        tasks: eligibleTasks.map((task) => ({ taskId: task.id, storyName: storyLabelForSync(task) })),
      });

      const results: BulkSyncTaskResult[] = [];
      const pushedPatches: Array<{ id: string; patch: Partial<Task> }> = [];
      let synced = 0;
      let failed = 0;

      await mapWithConcurrency(eligibleTasks, JIRA_SYNC_CONCURRENCY, async (task) => {
        markJiraRunning(task.id);
        try {
          const response = await fetch(`/api/integrations/jira/tasks/${encodeURIComponent(task.id)}/push`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-squad-id": activeSquadId,
            },
            body: JSON.stringify({ task }),
          });
          const body = await readJsonBody<{
            error: string;
            jira: Task["jira"];
            warnings: string[];
            errors: string[];
            statusFromChildren: BulkSyncTaskResult["statusFromChildren"];
          }>(response);
          if (!response.ok) {
            failed += 1;
            const error = body.error ?? jiraRequestFailureMessage("Push", response.status);
            markJiraDone({ taskId: task.id, ok: false, error });
            results.push({
              taskId: task.id,
              storyName: storyLabelForSync(task),
              ok: false,
              error,
            });
            return;
          }
          synced += 1;
          if (body.jira || body.statusFromChildren) {
            const latestTags = usePlannerStore.getState().tasks.find((item) => item.id === task.id)?.tags;
            const tags = withoutLegacyNeedsPushTag(latestTags);
            pushedPatches.push({
              id: task.id,
              patch: {
                ...(body.jira ? { jira: body.jira } : {}),
                ...(body.statusFromChildren ? { status: body.statusFromChildren.to } : {}),
                ...(tags !== latestTags ? { tags } : {}),
              },
            });
          }
          markJiraDone({ taskId: task.id, ok: true });
          results.push({
            taskId: task.id,
            storyName: storyLabelForSync(task),
            ok: true,
            jira: body.jira,
            warnings: body.warnings,
            errors: body.errors,
            statusFromChildren: body.statusFromChildren,
          });
        } catch {
          failed += 1;
          const error = jiraRequestFailureMessage("Push");
          markJiraDone({ taskId: task.id, ok: false, error });
          results.push({
            taskId: task.id,
            storyName: storyLabelForSync(task),
            ok: false,
            error,
          });
        }
      });

      // One board recalculation for the whole push instead of one per story.
      applyTaskPatches(pushedPatches);

      const summaryResult = formatBulkSyncSummaryModel({
        results,
        synced,
        failed,
        skipped: Math.max(0, selectedTasksForSync.length - eligibleTasks.length),
      });
      const syncPayload = {
        results,
        synced,
        failed,
        skipped: Math.max(0, selectedTasksForSync.length - eligibleTasks.length),
      };
      if (synced > 0) {
        setJiraSyncPhase("saving");
        const pushedIds = results.filter((row) => row.ok).map((row) => row.taskId);
        const saveResult = await savePlannerAfterJiraSync(activeSquadId, pushedIds);
        if (saveResult !== "saved") {
          if (saveResult === "conflict") usePlannerSaveStore.getState().markConflict();
          const failedModel = appendSummaryGroups(summaryResult.model, [
            {
              severity: "error",
              segments: emphasizeMessage(jiraSyncSaveFailureMessage(saveResult, "changes")),
              stories: [],
            },
          ]);
          const failedSummary = buildBulkSummaryResult(failedModel);
          finishJiraSync({
            summary: failedSummary.text,
            summaryModel: failedSummary.model,
            isError: true,
          });
          return;
        }
      }
      finishJiraSync({
        summary: summaryResult.text,
        summaryModel: summaryResult.model,
        isError: bulkSyncHasActionErrors(syncPayload),
        isWarning:
          !bulkSyncHasActionErrors(syncPayload) &&
          results.some((row) =>
            (row.warnings ?? []).some((message) => !isActionFailureMessage(message)),
          ),
      });
    });
  };

  const bulkSyncToJira = () =>
    pushTasksToJira(orderedTasks.filter((task) => selectedTaskIdSet.has(task.id)).map((task) => task.id));

  /**
   * Add discovered Jira tickets as board rows.
   * @param stories - Tickets missing from the board.
   * @returns Ids of the new rows.
   */
  const importDiscoveredStories = (stories: DiscoveredBoardStory[]): string[] => {
    if (stories.length === 0) return [];
    if (!visibleStatuses.includes(DEFAULT_TASK_STATUS)) {
      setVisibleStatuses((current) => [...current, DEFAULT_TASK_STATUS]);
    }
    const newIds = addTasks(
      stories.map((story) => ({
        storyName: story.summary,
        storyLink: story.storyLink,
        feDevs: story.feDevs ?? [],
        beDevs: story.beDevs ?? [],
        androidDevs: story.androidDevs ?? [],
        iosDevs: story.iosDevs ?? [],
        qcs: story.qcs ?? [],
        productManagers: [],
        feHours: story.feHours ?? 0,
        beHours: story.beHours ?? 0,
        androidHours: story.androidHours ?? 0,
        iosHours: story.iosHours ?? 0,
        qcHours: story.qcHours ?? 0,
        issueType: story.issueType ?? undefined,
        isEmStory: story.isEmStory ?? false,
        isPmStory: story.isPmStory ?? false,
        tags: [JIRA_SYNC_ADDED_TAG],
        warnings: [],
        isValid: true,
      })),
    );
    if (newIds[0]) setFocusTaskId(newIds[0]);
    return newIds;
  };

  const bulkPullFromJira = () => {
    runAfterBulkMenuClose(async () => {
      if (!activeSquadId) {
        window.alert("Select a squad before syncing from Jira.");
        return;
      }

      const selectedRows = orderedTasks.filter((task) => selectedTaskIdSet.has(task.id));
      const selectedTasksForSync = selectedRows
        .map((row) => getTaskForJiraSync(row.id))
        .filter((task): task is Task => task !== null);

      const eligibleTasks = selectedTasksForSync.filter(isTaskEligibleForJiraPull);
      const discopedTasks = selectedTasksForSync.filter((task) => isDiscopedTaskStatus(task.status));

      setJiraSyncPreparing({
        mode: "pull",
        title: "Getting ready to pull",
        detail: "Searching Jira for this squad's open-sprint tickets, leftover open work from closed sprints, and EM tickets with no sprint…",
      });
      const found = await searchMissingJiraStories(activeSquadId);
      setJiraSyncPreparing(null);
      const missingStories = found.stories;
      let discoverWarning = found.warning;
      if (found.error) {
        if (eligibleTasks.length === 0) {
          window.alert(found.error);
          return;
        }
        discoverWarning = found.error;
      }

      if (eligibleTasks.length === 0 && missingStories.length === 0) {
        window.alert(
          discopedTasks.length > 0
            ? "Discoped stories are not synced from Jira."
            : discoverWarning ||
                (selectedTasksForSync.length > 0
                  ? "No selected stories with a Jira link to pull."
                  : "No matching Jira tickets are missing from the dashboard."),
        );
        return;
      }
      if (
        !window.confirm(
          [
            formatBulkPullConfirmMessage(
              eligibleTasks.length,
              selectedTasksForSync.length,
              discopedTasks.length,
              missingStories.length,
            ),
            discoverWarning,
          ]
            .filter(Boolean)
            .join("\n\n"),
        )
      ) {
        return;
      }

      const addedTaskIds = importDiscoveredStories(missingStories);

      const importedTasks = missingStories
        .map((story) =>
          usePlannerStore.getState().tasks.find((task) => parseJiraIssueKey(task.storyLink) === story.key),
        )
        .filter((task): task is Task => task != null && isTaskEligibleForJiraPull(task));
      const tasksToPull = [...eligibleTasks, ...importedTasks];
      const importedLine =
        missingStories.length > 0
          ? `Added ${missingStories.length === 1 ? "1 story" : `${missingStories.length} stories`} from Jira that ${missingStories.length === 1 ? "was" : "were"} not on the dashboard.`
          : "";

      await runJiraPullForTasks(activeSquadId, tasksToPull, {
        skippedCount: Math.max(0, selectedTasksForSync.length - eligibleTasks.length),
        discoverWarning,
        headlinePrefix: importedLine,
        forceSave: missingStories.length > 0,
        addedTaskIds,
      });
      openBulkAssigneesForNewTasks(addedTaskIds, "jira");
    });
  };

  useEffect(() => {
    setPlannerReadySquadId(getPlannerServerReadySquadId());
    return subscribePlannerServerReady(() => setPlannerReadySquadId(getPlannerServerReadySquadId()));
  }, []);

  useEffect(() => {
    const clearPullNotice = () => {
      pullSuggestRequestRef.current += 1;
      setPullSuggest(null);
    };
    window.addEventListener("squad-switch-started", clearPullNotice);
    return () => window.removeEventListener("squad-switch-started", clearPullNotice);
  }, []);

  /**
   * On dashboard open, and every 3 hours after that, offer to pull the stories Jira changed
   * and add tickets that are not on the board.
   */
  useEffect(() => {
    if (!isEditor || !hasHydrated || !activeSquadId) return;
    if (plannerReadySquadId !== activeSquadId) return;

    let cancelled = false;
    const run = async () => {
      if (useJiraSyncStore.getState().active || useJiraSyncStore.getState().preparing) return;
      const requestId = ++pullSuggestRequestRef.current;
      const squadId = activeSquadId;
      const board = usePlannerStore.getState().tasks;
      const candidates = tasksEligibleForPullSuggestion(board);
      const [remote, found] = await Promise.all([
        candidates.length > 0 ? checkRemoteJiraChanges(squadId, candidates) : Promise.resolve([]),
        searchMissingJiraStories(squadId),
      ]);
      if (cancelled || requestId !== pullSuggestRequestRef.current) return;
      if (usePlannerStore.getState().activeSquadId !== squadId) return;
      const latest = usePlannerStore.getState().tasks;
      const changed = remote ? storiesSafeToSuggestPull(latest, remote) : [];
      const newStories = found.stories.map((story) => ({ key: story.key, summary: story.summary }));
      if (changed.length === 0 && newStories.length === 0) {
        setPullSuggest(null);
        return;
      }
      setPullSuggest({ changed, newStories });
    };

    setPullSuggest(null);
    void run();
    const intervalId = window.setInterval(() => {
      void run();
    }, PULL_SUGGEST_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      setPullSuggest(null);
    };
  }, [isEditor, hasHydrated, activeSquadId, plannerReadySquadId]);

  /** Hide the pull banner until the next dashboard open or the next 3-hour check. */
  const dismissPullSuggestion = () => {
    pullSuggestRequestRef.current += 1;
    setPullSuggest(null);
  };

  /**
   * Pull the stories the banner sensed, and add tickets Jira has that are not here yet.
   * Stories edited in the planner, and stories Jira did not change, are left as they are.
   */
  const acceptPullSuggestion = () => {
    if (!activeSquadId || !pullSuggest) return;
    if (useJiraSyncStore.getState().active || useJiraSyncStore.getState().preparing) return;
    const squadId = activeSquadId;
    const suggestedChanged = pullSuggest.changed;
    pullSuggestRequestRef.current += 1;
    setPullSuggest(null);
    void (async () => {
      setJiraSyncPreparing({
        mode: "pull",
        title: "Getting ready to pull",
        detail: "Searching Jira for tickets that are not on the board yet…",
      });
      const found = await searchMissingJiraStories(squadId);
      setJiraSyncPreparing(null);
      if (usePlannerStore.getState().activeSquadId !== squadId) return;
      const addedTaskIds = importDiscoveredStories(found.stories);
      const board = usePlannerStore.getState().tasks;
      const changedTasks = tasksForSuggestedPull(board, suggestedChanged);
      const changedIds = new Set(changedTasks.map((task) => task.id));
      const addedIds = new Set(addedTaskIds);
      const importedTasks = board.filter(
        (task) => addedIds.has(task.id) && isTaskEligibleForJiraPull(task) && !changedIds.has(task.id),
      );
      const tasksToPull = [...changedTasks, ...importedTasks];
      const skippedCount = suggestedChanged.filter((story) => !changedIds.has(story.taskId)).length;
      if (tasksToPull.length === 0 && addedTaskIds.length === 0) {
        window.alert(found.error || "No changed stories to pull, and no new tickets to add.");
        return;
      }
      const importedLine =
        found.stories.length > 0
          ? `Added ${found.stories.length === 1 ? "1 story" : `${found.stories.length} stories`} from Jira that ${found.stories.length === 1 ? "was" : "were"} not on the dashboard.`
          : "";
      await runJiraPullForTasks(squadId, tasksToPull, {
        skippedCount,
        discoverWarning: found.warning ?? found.error,
        headlinePrefix: importedLine,
        forceSave: addedTaskIds.length > 0,
        addedTaskIds,
      });
      openBulkAssigneesForNewTasks(addedTaskIds, "jira");
    })();
  };

  // eslint-disable-next-line react-hooks/preserve-manual-memoization -- sort depends on live schedule map
  const orderedTasks = useMemo(() => {
    const filtered = tasks.filter((task) => {
      if (boardSearch.trim()) return taskMatchesBoardSearch(task, boardSearch);
      const statusVisible = visibleStatuses.some(
        (status) => status.trim().toLowerCase() === task.status.trim().toLowerCase(),
      );
      if (!statusVisible) return false;
      if (!taskMatchesJiraSprintFilter(task, jiraSprintFilter)) return false;
      return true;
    }).filter((task) => {
      const pmStory = isOwnerPmStory(task, squadPmNames, resources);
      if (!taskMatchesOwnerBuckets(task, ownerBucketSet, pmStory, teamPeopleMatchSet, pmPeopleMatchSet)) {
        return false;
      }
      if (!taskMatchesIssueTypeFilter(task, typeFilter)) return false;
      if (kindFilter === "standalone" && !isParentlessPlannerTask(task)) return false;
      if (kindFilter === "stories" && isParentlessPlannerTask(task)) return false;
      if (needsPushFilterActive && !pendingJiraChangesById.has(task.id)) return false;
      return true;
    });
    const releaseDateById = new Map(
      safeResult.tasks.map((item) => [item.id, item.releaseDate] as const),
    );
    const sorted = sortTasksForDashboard(filtered, releaseDateById, dashboardSort);
    if (needsPushFilterActive && unpushedOrderRef.current && unpushedOrderRef.current.length > 0) {
      return sortTasksByFrozenOrder(filtered, unpushedOrderRef.current);
    }
    return sorted;
  }, [tasks, safeResult.tasks, visibleStatuses, jiraSprintFilter, ownerBucketSet, teamPeopleMatchSet, pmPeopleMatchSet, typeFilter, kindFilter, needsPushFilterActive, pendingJiraChangesById, dashboardSort, squadPmNames, resources, boardSearch]);

  useEffect(() => {
    if (!needsPushFilterActive) {
      unpushedOrderRef.current = null;
      return;
    }
    if (!unpushedOrderRef.current) {
      unpushedOrderRef.current = orderedTasks.map((task) => task.id);
    }
  }, [needsPushFilterActive, orderedTasks]);

  useEffect(() => {
    if (!focusTaskId) return;
    if (!orderedTasks.some((task) => task.id === focusTaskId)) return;
    const row = tableScrollRef.current?.querySelector(`[data-task-id="${CSS.escape(focusTaskId)}"]`);
    if (row instanceof HTMLElement) {
      row.scrollIntoView({ block: "center", behavior: "smooth", inline: "nearest" });
    }
    const timer = window.setTimeout(() => setFocusTaskId(null), 1800);
    return () => window.clearTimeout(timer);
    // Scroll once when a row is focused. Later edits must not pull the list back to that row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTaskId]);

  useEffect(() => {
    const el = tableScrollRef.current;
    if (!el) return;
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    if (el.scrollTop > max) el.scrollTop = max;
  }, [orderedTasks]);

  const releaseGroupColorMap = useMemo(
    () => buildReleaseGroupColorMap(orderedTasks.map((task) => task.releaseGroup)),
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- orderedTasks is derived each render
    [orderedTasks],
  );

  // eslint-disable-next-line react-hooks/preserve-manual-memoization -- Set identity for selection checks
  const selectedTaskIdSet = useMemo(() => new Set(selectedTaskIds), [selectedTaskIds]);
  const expandedJiraTaskIdSet = useMemo(() => new Set(expandedJiraTaskIds), [expandedJiraTaskIds]);
  const expandedDetailsTaskIdSet = useMemo(() => new Set(expandedDetailsTaskIds), [expandedDetailsTaskIds]);
  const expandedSubtaskTaskIdSet = useMemo(() => new Set(expandedSubtaskTaskIds), [expandedSubtaskTaskIds]);
  const detailsColumnsVisible = detailsColumnsOpen && orderedTasks.length > 0;
  const tableColSpan = detailsColumnsVisible ? 12 : 7;
  const hasVisibleSubtasks = orderedTasks.some((task) => (task.jira?.subtasks?.length ?? 0) > 0);
  const visibleSelectedCount = useMemo(
    () => orderedTasks.filter((task) => selectedTaskIdSet.has(task.id)).length,
    [orderedTasks, selectedTaskIdSet],
  );
  const selectedTasks = useMemo(
    () => orderedTasks.filter((task) => selectedTaskIdSet.has(task.id)),
    [orderedTasks, selectedTaskIdSet],
  );
  const groupStoriesTasks = useMemo(() => {
    if (!groupStoriesIds) return [];
    const idSet = new Set(groupStoriesIds);
    return tasks.filter((task) => idSet.has(task.id));
  }, [groupStoriesIds, tasks]);
  const groupStoriesCurrentGroups = useMemo(() => {
    const countByGroup = new Map<string, number>();
    for (const task of groupStoriesTasks) {
      const group = normalizeReleaseGroup(task.releaseGroup);
      if (group) countByGroup.set(group, (countByGroup.get(group) ?? 0) + 1);
    }
    return [...countByGroup].map(([name, count]) => ({ name, count }));
  }, [groupStoriesTasks]);
  const boardReleaseGroups = useMemo(
    () =>
      groupStoriesIds
        ? [
            ...new Set(
              tasks
                .map((task) => normalizeReleaseGroup(task.releaseGroup))
                .filter((group): group is string => group != null),
            ),
          ].sort((left, right) => left.localeCompare(right))
        : [],
    [groupStoriesIds, tasks],
  );
  const bulkStatusTasks = useMemo(() => {
    if (!bulkStatusIds) return [];
    const idSet = new Set(bulkStatusIds);
    return tasks.filter((task) => idSet.has(task.id));
  }, [bulkStatusIds, tasks]);
  const commentsTask = useMemo(
    () => (commentsTaskId ? tasks.find((task) => task.id === commentsTaskId) ?? null : null),
    [commentsTaskId, tasks],
  );
  const commentsIssueKey = commentsTask ? parseJiraIssueKey(commentsTask.storyLink) : null;
  const closeComments = useCallback(() => setCommentsTaskId(null), []);
  const commentsPrefetchTimerRef = useRef<number | null>(null);
  const cancelCommentsPrefetch = () => {
    if (commentsPrefetchTimerRef.current != null) window.clearTimeout(commentsPrefetchTimerRef.current);
    commentsPrefetchTimerRef.current = null;
  };
  /** Start loading a story's comments when the pointer rests on its Comments chip (not on every pass-over). */
  const scheduleCommentsPrefetch = (storyLink: string) => {
    const issueKey = parseJiraIssueKey(storyLink);
    if (!issueKey || !activeSquadId) return;
    cancelCommentsPrefetch();
    commentsPrefetchTimerRef.current = window.setTimeout(() => {
      commentsPrefetchTimerRef.current = null;
      prefetchStoryComments(issueKey, activeSquadId);
    }, COMMENTS_PREFETCH_DELAY_MS);
  };
  const bulkStatusCurrent = useMemo(() => {
    const countByStatus = new Map<string, number>();
    for (const task of bulkStatusTasks) {
      countByStatus.set(task.status, (countByStatus.get(task.status) ?? 0) + 1);
    }
    return [...countByStatus].map(([status, count]) => ({ status, count }));
  }, [bulkStatusTasks]);
  const bulkAssigneesTasks = useMemo(() => {
    if (!bulkAssignees) return [];
    const tasksById = new Map(tasks.map((task) => [task.id, task]));
    return bulkAssignees.taskIds
      .map((taskId) => tasksById.get(taskId))
      .filter((task): task is Task => task != null);
  }, [bulkAssignees, tasks]);
  const selectedJiraPushEligibleCount = useMemo(
    () => selectedTasks.filter((task) => isTaskEligibleForJiraSync(task)).length,
    [selectedTasks],
  );

  const jiraSyncInProgress = jiraSyncActive || jiraSyncPreparing !== null;

  const needsPushCount = pendingJiraChangesById.size;
  const needsPushToolbarHint = useMemo(() => {
    if (needsPushCount === 0) return "";
    const names = tasks
      .filter((task) => pendingJiraChangesById.has(task.id))
      .slice(0, 6)
      .map((task) => `• ${storyDisplayName(task)} (${pendingJiraChangesById.get(task.id)?.length ?? 0} changes)`);
    const more = needsPushCount > names.length ? [`• …and ${needsPushCount - names.length} more`] : [];
    const noun = needsPushCount === 1 ? "story was" : "stories were";
    return [
      `Filter — ${needsPushCount} ${noun} edited in the planner since the last Jira sync; Jira still shows the old values:`,
      ...names,
      ...more,
      needsPushFilterActive
        ? "Click again to turn this off and restore the default filters."
        : "Click to show only these stories. Other filters open to All. This does not push anything.",
      "To push: select the stories, then Actions → Push to Jira.",
    ].join("\n");
  }, [needsPushCount, tasks, pendingJiraChangesById, needsPushFilterActive]);

  const toggleUnpushedFilter = () => {
    setIsSprintFilterOpen(false);
    setIsStatusFilterOpen(false);
    setTypeFilterOpen(false);
    setOwnerFilterOpen(false);
    setKindFilterOpen(false);
    setIsSortMenuOpen(false);
    if (needsPushOnly) {
      restoreDefaultBoardFilters();
      return;
    }
    setNeedsPushOnly(true);
    setJiraSprintFilter("all");
    setVisibleStatuses([...statusFilterOptions]);
    setTypeFilter([...typeFilterOptions]);
    setOwnerBuckets([]);
    setOwnerPeople([]);
    setKindFilter("all");
    setBoardSearch("");
  };

  // Pending changes per story the first time it was seen this session; leaving warns only about newer edits.
  const firstSeenPendingRef = useRef(new Map<string, string>());
  const latestPendingRef = useRef(pendingJiraChangesById);
  useEffect(() => {
    latestPendingRef.current = pendingJiraChangesById;
    const seen = firstSeenPendingRef.current;
    for (const task of tasks) {
      if (!seen.has(task.id)) seen.set(task.id, pendingChangesSignature(pendingJiraChangesById.get(task.id)));
    }
  }, [tasks, pendingJiraChangesById]);

  useEffect(() => {
    if (!isEditor) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const seen = firstSeenPendingRef.current;
      const editedThisSession = [...latestPendingRef.current].some(
        ([taskId, changes]) => seen.get(taskId) !== pendingChangesSignature(changes),
      );
      if (!editedThisSession) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isEditor]);
  const allVisibleSelected =
    orderedTasks.length > 0 && visibleSelectedCount === orderedTasks.length;

  useEffect(() => {
    const visibleIds = new Set(orderedTasks.map((task) => task.id));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- prune selection when filters hide rows
    setSelectedTaskIds((current) => {
      const next = current.filter((id) => visibleIds.has(id));
      return next.length === current.length ? current : next;
    });
    setExpandedDetailsTaskIds((current) => {
      const next = current.filter((id) => visibleIds.has(id));
      return next.length === current.length ? current : next;
    });
    setExpandedSubtaskTaskIds((current) => {
      const next = current.filter((id) => visibleIds.has(id));
      return next.length === current.length ? current : next;
    });
  }, [orderedTasks]);

  const toggleSubtaskStatusesExpanded = (taskId: string) => {
    setExpandedSubtaskTaskIds((current) =>
      current.includes(taskId) ? current.filter((id) => id !== taskId) : [...current, taskId],
    );
  };

  const toggleTaskSelected = (taskId: string) => {
    setSelectedTaskIds((current) =>
      current.includes(taskId) ? current.filter((id) => id !== taskId) : [...current, taskId],
    );
  };

  const selectAllVisibleTasks = () => {
    setSelectedTaskIds(orderedTasks.map((task) => task.id));
  };

  const clearTaskSelection = () => {
    setSelectedTaskIds([]);
    setIsBulkStoryMenuOpen(false);
  };

  const toggleJiraExpanded = (taskId: string) => {
    setExpandedJiraTaskIds((current) =>
      current.includes(taskId) ? current.filter((id) => id !== taskId) : [...current, taskId],
    );
  };

  const toggleDetailsExpanded = (taskId: string) => {
    setExpandedDetailsTaskIds((current) =>
      current.includes(taskId) ? current.filter((id) => id !== taskId) : [...current, taskId],
    );
  };

  /** Header Show/Hide: hiding also closes stories opened one by one so nothing stays expanded. */
  const toggleDetailsColumns = () => {
    if (detailsColumnsVisible) {
      setDetailsColumnsOpen(false);
      setExpandedDetailsTaskIds([]);
      return;
    }
    setDetailsColumnsOpen(true);
  };

  const detailsHeaderToggle = (
    <TableHeaderToggle
      expanded={detailsColumnsVisible}
      disabled={orderedTasks.length === 0}
      label={detailsColumnsVisible ? "Hide estimations" : "Show estimations"}
      title={
        detailsColumnsVisible
          ? "Hide the Backend–PM estimation columns for all visible stories"
          : "Show Backend–PM estimation hours for all visible stories"
      }
      onToggle={toggleDetailsColumns}
    />
  );

  /** Header Show/Hide: hiding also closes subtask lists opened one by one so nothing stays expanded. */
  const toggleSubtaskStatuses = () => {
    if (subtaskStatusesVisible) {
      setSubtaskStatusesVisible(false);
      setExpandedSubtaskTaskIds([]);
      return;
    }
    setSubtaskStatusesVisible(true);
  };

  const subtaskStatusesHeaderToggle = (
    <TableHeaderToggle
      expanded={subtaskStatusesVisible}
      disabled={!hasVisibleSubtasks}
      label={subtaskStatusesVisible ? "Hide subtasks" : "Show subtasks"}
      title={
        hasVisibleSubtasks
          ? subtaskStatusesVisible
            ? "Hide Jira subtask statuses under each story status"
            : "Show Jira subtask statuses under each story status"
          : "No visible story has linked Jira subtasks"
      }
      onToggle={toggleSubtaskStatuses}
    />
  );

  const positionMobileOptions = (trigger: HTMLElement) => {
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(Math.max(280, rect.width), Math.min(320, window.innerWidth - 16));
    const top = Math.min(rect.bottom + 4, window.innerHeight - 140);
    const left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8);
    setMobileOptionsPos({ top, left, width });
  };

  const toggleMobileOptions = (taskId: string, trigger: HTMLElement) => {
    setAssigneePickerOpen(null);
    setStoryFieldsOpen(null);
    if (mobileOptionsOpen?.taskId === taskId) {
      setMobileOptionsOpen(null);
      return;
    }
    positionMobileOptions(trigger);
    setMobileOptionsOpen({ taskId, trigger });
  };

  const expandJiraForSelected = () => {
    closeBulkStoryMenu();
    const ids = orderedTasks.filter((task) => selectedTaskIdSet.has(task.id)).map((task) => task.id);
    setExpandedJiraTaskIds((current) => [...new Set([...current, ...ids])]);
  };

  const hideJiraForSelected = () => {
    closeBulkStoryMenu();
    const ids = new Set(
      orderedTasks.filter((task) => selectedTaskIdSet.has(task.id)).map((task) => task.id),
    );
    setExpandedJiraTaskIds((current) => current.filter((id) => !ids.has(id)));
  };

  const selectedJiraUpdatesVisible =
    visibleSelectedCount > 0 &&
    orderedTasks
      .filter((task) => selectedTaskIdSet.has(task.id))
      .every((task) => expandedJiraTaskIdSet.has(task.id));

  const applyAddedJiraSprints = (
    addedRows: Array<{ taskId: string; jiraSprintId: number; jiraSprintName: string }>,
  ) => {
    const bySprint = new Map<string, { ids: string[]; jiraSprintId: number; jiraSprintName: string }>();
    for (const row of addedRows) {
      const key = `${row.jiraSprintId}`;
      const group = bySprint.get(key) ?? {
        ids: [],
        jiraSprintId: row.jiraSprintId,
        jiraSprintName: row.jiraSprintName,
      };
      group.ids.push(row.taskId);
      bySprint.set(key, group);
    }
    for (const group of bySprint.values()) {
      updateTasks(group.ids, {
        jiraSprintId: group.jiraSprintId,
        jiraSprintName: group.jiraSprintName,
        jiraSprintState: "active",
      });
    }
  };

  const postAddJiraSprints = async (
    tasks: Array<{ id: string; storyName: string; storyLink: string; jiraSprintState: string | null }>,
    sprintIdByProject?: Record<string, number>,
  ) => {
    if (!activeSquadId) return;
    setJiraSyncPreparing({
      mode: "sprint",
      title: sprintIdByProject ? "Updating Jira" : "Checking Jira",
      detail: sprintIdByProject
        ? "Adding the selected stories to the sprint you chose…"
        : "Reading the open sprints, then updating the tickets…",
    });
    try {
      const response = await fetch("/api/integrations/jira/sprints/add", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-squad-id": activeSquadId,
        },
        body: JSON.stringify({
          tasks,
          ...(sprintIdByProject ? { sprintIdByProject } : {}),
        }),
      });
      const body = (await response.json()) as {
        error?: string;
        added?: Array<{ taskId: string; jiraSprintId: number; jiraSprintName: string }>;
        skipped?: Array<{ storyName: string; reason: string }>;
        choices?: JiraSprintChoice[];
      };
      if (!response.ok) {
        setActionFeedback(body.error ?? "Could not add the Jira sprint.");
        return;
      }
      const addedRows = body.added ?? [];
      applyAddedJiraSprints(addedRows);
      if ((body.choices?.length ?? 0) > 0) {
        setJiraSprintChoices(body.choices ?? null);
        return;
      }
      const skippedRows = body.skipped ?? [];
      const sprintNames = [...new Set(addedRows.map((row) => row.jiraSprintName).filter(Boolean))];
      const sprintLabel = sprintNames.length === 1 ? ` (${sprintNames[0]})` : "";
      const addedLine =
        addedRows.length === 1
          ? `Added 1 story to the Jira sprint${sprintLabel}.`
          : `Added ${addedRows.length} stories to the Jira sprint${sprintLabel}.`;
      const skippedLine =
        skippedRows.length > 0
          ? ` Skipped: ${skippedRows.map((row) => `${row.storyName} (${row.reason})`).join(", ")}.`
          : "";
      setActionFeedback(`${addedLine}${skippedLine}`);
    } catch {
      setActionFeedback("Could not add the Jira sprint.");
    } finally {
      setJiraSyncPreparing(null);
    }
  };

  const addSelectedJiraSprints = () => {
    if (!isEditor || !activeSquadId) return;
    const { eligible, skipped } = partitionJiraSprintAdd(selectedTasks);
    closeBulkStoryMenu();
    if (eligible.length === 0) {
      setActionFeedback(
        skipped.length === 0
          ? "Select stories that are not already in the open Jira sprint."
          : skipped.map((row) => `${row.storyName}: ${row.reason}`).join(" "),
      );
      return;
    }
    const noun = eligible.length === 1 ? "story" : "stories";
    if (
      !window.confirm(`Add ${eligible.length} ${noun} to a Jira sprint? This updates the ticket in Jira.`)
    ) {
      return;
    }
    const tasks = selectedTasks.map((task) => ({
      id: task.id,
      storyName: task.storyName,
      storyLink: task.storyLink ?? "",
      jiraSprintState: task.jiraSprintState ?? null,
    }));
    pendingJiraSprintAddTasks.current = tasks;
    void postAddJiraSprints(tasks);
  };

  const clearSelectedJiraSprints = () => {
    if (!isEditor || !activeSquadId) return;
    const { eligible, skipped } = partitionJiraSprintClear(selectedTasks);
    closeBulkStoryMenu();
    if (eligible.length === 0) {
      setActionFeedback(
        skipped.length === 0
          ? "Select stories that are in an open Jira sprint."
          : skipped.map((row) => `${row.storyName}: ${row.reason}`).join(" "),
      );
      return;
    }
    const noun = eligible.length === 1 ? "story" : "stories";
    if (
      !window.confirm(
        `Remove ${eligible.length} ${noun} from the Jira sprint? They stay on this board with no Jira sprint.`,
      )
    ) {
      return;
    }
    void (async () => {
      setJiraSyncPreparing({
        mode: "sprint",
        title: "Updating Jira",
        detail: "Removing the selected stories from their Jira sprint…",
      });
      try {
        const response = await fetch("/api/integrations/jira/sprints/clear", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-squad-id": activeSquadId,
          },
          body: JSON.stringify({
            tasks: selectedTasks.map((task) => ({
              id: task.id,
              storyName: task.storyName,
              storyLink: task.storyLink,
              jiraSprintState: task.jiraSprintState ?? null,
            })),
          }),
        });
        const body = (await response.json()) as {
          error?: string;
          cleared?: Array<{ taskId: string }>;
          skipped?: Array<{ storyName: string; reason: string }>;
        };
        if (!response.ok) {
          setActionFeedback(body.error ?? "Could not remove the Jira sprint.");
          return;
        }
        const clearedIds = (body.cleared ?? []).map((row) => row.taskId);
        if (clearedIds.length > 0) {
          updateTasks(clearedIds, { jiraSprintId: null, jiraSprintName: null, jiraSprintState: "none" });
        }
        const skippedRows = body.skipped ?? skipped;
        const clearedLine =
          clearedIds.length === 1
            ? "Removed 1 story from its Jira sprint."
            : `Removed ${clearedIds.length} stories from their Jira sprint.`;
        const skippedLine =
          skippedRows.length > 0
            ? ` Skipped: ${skippedRows.map((row) => `${row.storyName} (${row.reason})`).join(", ")}.`
            : "";
        setActionFeedback(`${clearedLine}${skippedLine}`);
      } catch {
        setActionFeedback("Could not remove the Jira sprint.");
      } finally {
        setJiraSyncPreparing(null);
      }
    })();
  };

  const toggleJiraUpdatesForSelected = () => {
    if (selectedJiraUpdatesVisible) {
      hideJiraForSelected();
    } else {
      expandJiraForSelected();
    }
  };

  const setBufferHoursForSelected = () => {
    if (!canManageSprintLifecycle) return;
    runAfterBulkMenuClose(() => {
      const ids = selectedTasks.map((task) => task.id);
      if (ids.length === 0) {
        return;
      }
      const raw = window.prompt(
        `Set buffer hours for ${ids.length} selected ${ids.length === 1 ? "story" : "stories"}`,
        "0",
      );
      if (raw == null) {
        return;
      }
      const next = clampHours(Number(raw));
      updateTasks(ids, { bufferHours: next });
      setActionFeedback(
        ids.length === 1
          ? `Buffer set to ${next}h for 1 story.`
          : `Buffer set to ${next}h for ${ids.length} stories.`,
      );
    });
  };

  const copyStoryLinksForSelected = () => {
    runAfterBulkMenuClose(async () => {
      if (selectedTasks.length === 0) {
        return;
      }
      try {
        await copySelectedStoriesToClipboard(
          selectedTasks.map((task) => ({
            storyName: task.storyName,
            storyLink: task.storyLink,
          })),
        );
        setActionFeedback(
          selectedTasks.length === 1
            ? "Copied 1 story link."
            : `Copied ${selectedTasks.length} story links.`,
        );
      } catch {
        setActionFeedback("Could not copy story links.");
      }
    });
  };

  const addTagForSelected = () => {
    runAfterBulkMenuClose(() => {
      if (selectedTasks.length === 0) {
        return;
      }
      if (selectedTasks.length === 1) {
        setTagInputDraft("");
        setTaskTagModalId(selectedTasks[0].id);
        return;
      }
      const raw = window.prompt(`Add a tag to ${selectedTasks.length} selected stories`);
      if (raw == null) {
        return;
      }
      const tag = raw.trim();
      if (!tag) {
        return;
      }
      selectedTasks.forEach((task) => {
        const existing = task.tags ?? [];
        if (existing.some((item) => item.toLowerCase() === tag.toLowerCase())) {
          return;
        }
        updateTask(task.id, { tags: [...existing, tag] });
      });
      setActionFeedback(`Tag "${tag}" added to selected stories.`);
    });
  };

  const openGroupStoriesForSelected = () => {
    runAfterBulkMenuClose(() => {
      if (selectedTasks.length > 0) {
        setGroupStoriesIds(selectedTasks.map((task) => task.id));
      }
    });
  };

  const openBulkStatusForSelected = () => {
    runAfterBulkMenuClose(() => {
      if (selectedTasks.length > 0) {
        setBulkStatusIds(selectedTasks.map((task) => task.id));
      }
    });
  };

  const addTodoForSelected = () => {
    runAfterBulkMenuClose(() => {
      if (selectedTasks.length === 0) {
        return;
      }
      if (selectedTasks.length === 1) {
        setTodoModalDraft(selectedTasks[0].taskNotes ?? "");
        setTaskTodoModalId(selectedTasks[0].id);
        return;
      }
      const raw = window.prompt(`Add todo line(s) to ${selectedTasks.length} selected stories`);
      if (raw == null) {
        return;
      }
      const addition = raw.trim();
      if (!addition) {
        return;
      }
      selectedTasks.forEach((task) => {
        const current = (task.taskNotes ?? "").trim();
        updateTask(task.id, { taskNotes: current ? `${current}\n${addition}` : addition });
      });
      setActionFeedback(`Todo added to ${selectedTasks.length} selected stories.`);
    });
  };

  /** Row ↺ next to Needs push: after a confirm, set the edited fields back to what Jira had at the last pull/push. */
  const revertTaskToJira = (task: Task, changes: JiraPendingChange[]) => {
    if (jiraSyncInProgress) return;
    const storyLabel = task.storyName.trim() || task.storyLink.trim() || "this story";
    const skippedLines = formatSubtaskAssigneesOutsideRole(subtaskAssigneesOutsideRole(task, resources));
    const skippedNote = skippedLines.length > 0 ? `\n\n⚠ Not put back:\n${skippedLines.map((line) => `• ${line}`).join("\n")}` : "";
    if (!window.confirm(`${storyLabel}\n\n${formatRevertToJiraHint(changes)}${skippedNote}`)) return;
    updateTask(task.id, buildRevertToJiraPatch(task));
    setActionFeedback(
      [
        `Reverted ${changes.length} ${changes.length === 1 ? "field" : "fields"} on "${storyLabel}" to the Jira values.`,
        ...skippedLines.map((line) => `⚠ ${line}.`),
      ].join(" "),
    );
  };

  const removeSelectedTasks = () => {
    runAfterBulkMenuClose(() => {
      if (selectedTasks.length === 0) {
        return;
      }
      if (selectedTasks.length === 1) {
        setTaskPendingDelete(selectedTasks[0].id);
        return;
      }
      if (
        !window.confirm(
          `Remove ${selectedTasks.length} selected stories from the planner? This cannot be undone.`,
        )
      ) {
        return;
      }
      selectedTasks.forEach((task) => removeTask(task.id));
      setSelectedTaskIds([]);
      setActionFeedback(`${selectedTasks.length} stories removed.`);
    });
  };

  const totalStoryCount = tasks.length;
  const visibleStoryCount = orderedTasks.length;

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

  const updateIntegrationFlags = (
    task: Task,
    patch: Partial<NonNullable<Task["integrationFlags"]>>,
  ) => {
    updateTask(task.id, {
      integrationFlags: {
        needsDevOps: task.integrationFlags?.needsDevOps ?? false,
        needsCdc: task.integrationFlags?.needsCdc ?? false,
        needsDbSync: task.integrationFlags?.needsDbSync ?? false,
        needsOtherSquad: task.integrationFlags?.needsOtherSquad ?? false,
        needsThirdParty: task.integrationFlags?.needsThirdParty ?? false,
        ...patch,
      },
    });
  };

  const storyFieldsTask = storyFieldsOpen
    ? tasks.find((item) => item.id === storyFieldsOpen.taskId)
    : null;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden">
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
                      : "Default"}
              </span>
            </button>
            {isSortMenuOpen ? (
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
                          unpushedOrderRef.current = null;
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
              ) : null}
            </div>
          </div>
        </div>
      </div>
      {pullSuggest ? (
        <JiraPullSuggestBanner
          changed={pullSuggest.changed}
          newStories={pullSuggest.newStories}
          busy={jiraSyncInProgress}
          onPull={acceptPullSuggestion}
          onDismiss={dismissPullSuggestion}
        />
      ) : null}
      <JiraSyncBanner />
      <JiraSyncLoadingScreen />
      {pushConflict ? (
        <JiraPushConflictDialog
          eligibleCount={pushConflict.eligibleCount}
          changed={pushConflict.changed}
          leftOut={pushConflict.leftOut}
          statusJump={pushConflict.statusJump}
          onChoose={resolvePushConflict}
        />
      ) : null}
      {pushConfirm ? (
        <JiraPushConfirmDialog
          message={pushConfirm.message}
          statusJump={pushConfirm.statusJump}
          onChoose={resolvePushConfirm}
        />
      ) : null}
      {zeroHourOpen ? (
        <ZeroHourTicketsDialog tickets={gatherZeroHourTickets(tasks)} onClose={() => setZeroHourOpen(false)} />
      ) : null}
      {markProgressOpen ? (
        <MarkProgressDialog
          emCount={markProgressCounts.em}
          technicalCount={markProgressCounts.technical}
          onChoose={(scope) => {
            setMarkProgressOpen(false);
            if (!scope) return;
            setIsMarkingProgress(true);
            try {
              markProgressNow(scope);
              const count = scope === "em" ? markProgressCounts.em : markProgressCounts.em + markProgressCounts.technical;
              const label = scope === "em" ? "EM" : "EM and technical";
              setActionFeedback(
                count === 0
                  ? "Marked progress. No EM or technical stories were on the board, so Cur dates stayed as they were."
                  : `Marked progress for ${count} ${label} ${count === 1 ? "story" : "stories"}. Other stories kept their Cur dates.`,
              );
            } finally {
              window.setTimeout(() => setIsMarkingProgress(false), 250);
            }
          }}
        />
      ) : null}
      {actionFeedback ? (
        <div className="task-action-feedback" role="status" aria-live="polite">
          <span className="min-w-0">{actionFeedback}</span>
          <button
            type="button"
            className="task-action-feedback-dismiss"
            aria-label="Dismiss"
            title="Dismiss this message"
            onClick={() => setActionFeedback(null)}
          >
            ×
          </button>
        </div>
      ) : null}
      <div ref={tableScrollRef} className="table-shell task-table-scroll">
        <table className="task-table-fit text-[13px]">
          {detailsColumnsVisible ? (
            <colgroup>
              <col />
              <col />
              {DETAILS_ESTIMATE_COLUMNS.map((column) => (
                <col key={column.key} style={{ width: `${column.widthPercent}%` }} />
              ))}
              <col />
              <col />
              <col />
              <col />
            </colgroup>
          ) : null}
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
          <tbody>
            {orderedTasks.length === 0 ? (
              <tr>
                <td colSpan={tableColSpan} className="p-4 text-center text-sm text-slate-600">
                  <div className="flex flex-col items-center gap-2">
                    <span>
                      {ownerBuckets.length === 1 && ownerBuckets[0] === "em" && !anyEmStoryMarked
                        ? "No EM stories marked yet. Pull from Jira once to mark stories whose Jira assignee is this squad’s EM (User Management email) — refresh keeps those marks."
                        : ownerBuckets.length === 1 && ownerBuckets[0] === "pm" && !squadPmReady
                          ? "No squad PMs resolved yet. Add PM people on the roster (or PM emails in User Management) and map them on People → Jira assignees."
                          : ownerBuckets.length === 1 && ownerBuckets[0] === "pm" && !anyPmStoryMarked
                            ? "No PM-owned stories found. Stories whose assignee is a squad PM, or Stories with that PM in Product Managers, appear here."
                            : boardSearch.trim()
                              ? "No stories match that group or story number."
                              : "No tasks match the current filters."}
                    </span>
                    <button
                      type="button"
                      className="btn-secondary px-3 py-1.5 text-[13px]"
                      title="Clear every filter so all stories show again"
                      onClick={() => {
                        setVisibleStatuses(defaultVisibleStatusOptions);
                        setJiraSprintFilter("all");
                        clearOwnerFilter();
                        setTypeFilter([...typeFilterOptions]);
                        setKindFilter("all");
                        setBoardSearch("");
                      }}
                    >
                      Reset Filters
                    </button>
                  </div>
                </td>
              </tr>
            ) : null}
            {orderedTasks.map((task, taskIndex) => {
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
                              beOptions.map((item) => (
                                <label key={item.name} className="assignee-picker-option">
                                  <input
                                    type="checkbox"
                                    checked={task.beDevs.includes(item.name)}
                                    onChange={() => updateTask(task.id, { beDevs: toggleName(task.beDevs, item.name) })}
                                  />
                                  <button
                                    type="button"
                                    className="assignee-picker-option-name"
                                    title={`${item.name} — planned hours`}
                                    onClick={() => openAssigneeInsight(item.name, resources, setInsightResourceName)}
                                  >
                                    {resourceDisplayName(item)}
                                  </button>
                                </label>
                              )),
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
                              feOptions.map((item) => (
                                <label key={item.name} className="assignee-picker-option">
                                  <input
                                    type="checkbox"
                                    checked={task.feDevs.includes(item.name)}
                                    onChange={() => updateTask(task.id, { feDevs: toggleName(task.feDevs, item.name) })}
                                  />
                                  <button
                                    type="button"
                                    className="assignee-picker-option-name"
                                    title={`${item.name} — planned hours`}
                                    onClick={() => openAssigneeInsight(item.name, resources, setInsightResourceName)}
                                  >
                                    {resourceDisplayName(item)}
                                  </button>
                                </label>
                              )),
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
                                    mobileOptions.map((item) => (
                                      <label key={item.name} className="assignee-picker-option">
                                        <input
                                          type="checkbox"
                                          checked={task.androidDevs.includes(item.name)}
                                          onChange={() =>
                                            updateTask(task.id, {
                                              androidDevs: toggleName(task.androidDevs, item.name),
                                            })
                                          }
                                        />
                                        <button
                                          type="button"
                                          className="assignee-picker-option-name"
                                          title={`${item.name} — planned hours`}
                                          onClick={() =>
                                            openAssigneeInsight(item.name, resources, setInsightResourceName)
                                          }
                                        >
                                          {resourceDisplayName(item)}
                                        </button>
                                      </label>
                                    )),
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
                                    mobileOptions.map((item) => (
                                      <label key={item.name} className="assignee-picker-option">
                                        <input
                                          type="checkbox"
                                          checked={task.iosDevs.includes(item.name)}
                                          onChange={() =>
                                            updateTask(task.id, {
                                              iosDevs: toggleName(task.iosDevs, item.name),
                                            })
                                          }
                                        />
                                        <button
                                          type="button"
                                          className="assignee-picker-option-name"
                                          title={`${item.name} — planned hours`}
                                          onClick={() =>
                                            openAssigneeInsight(item.name, resources, setInsightResourceName)
                                          }
                                        >
                                          {resourceDisplayName(item)}
                                        </button>
                                      </label>
                                    )),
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
                              qcOptions.map((item) => (
                                <label key={item.name} className="assignee-picker-option">
                                  <input
                                    type="checkbox"
                                    checked={task.qcs.includes(item.name)}
                                    onChange={() => updateTask(task.id, { qcs: toggleName(task.qcs, item.name) })}
                                  />
                                  <button
                                    type="button"
                                    className="assignee-picker-option-name"
                                    title={`${item.name} — planned hours`}
                                    onClick={() => openAssigneeInsight(item.name, resources, setInsightResourceName)}
                                  >
                                    {resourceDisplayName(item)}
                                  </button>
                                </label>
                              )),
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
                                  pmOptions.map((item) => (
                                    <label key={item.name} className="assignee-picker-option">
                                      <input
                                        type="checkbox"
                                        checked={(task.productManagers ?? []).includes(item.name)}
                                        onChange={() =>
                                          updateTask(task.id, {
                                            productManagers: toggleName(task.productManagers ?? [], item.name),
                                          })
                                        }
                                      />
                                      <button
                                        type="button"
                                        className="assignee-picker-option-name"
                                        title={item.name}
                                        onClick={() =>
                                          openAssigneeInsight(item.name, resources, setInsightResourceName)
                                        }
                                      >
                                        {resourceDisplayName(item)}
                                      </button>
                                    </label>
                                  ))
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
            })}
          </tbody>
        </table>
      </div>
      {selectedTimelineTask && selectedTimelineComputed && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setSelectedTimelineTaskId(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-6xl overflow-auto rounded-2xl border border-slate-300 bg-white p-5 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  Story Timeline:{" "}
                  {(() => {
                    const href = storyHref(selectedTimelineTask.storyLink);
                    const label =
                      selectedTimelineTask.storyName ||
                      selectedTimelineTask.storyLink ||
                      selectedTimelineTask.id;
                    return href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-700 underline"
                    >
                      {label}
                    </a>
                    ) : (
                      label
                    );
                  })()}
                </h3>
                <p className="text-sm text-slate-600">
                  Status: {selectedTimelineTask.status}
                  {" · "}
                  UAT release:{" "}
                  {selectedTimelineNoReleaseLabel ??
                    (selectedTimelineComputed.releaseDate
                      ? fmt(selectedTimelineComputed.releaseDate)
                      : "Pending schedule")}
                  {selectedTimelineNoReleaseLabel ? (
                    <>
                      {" · "}
                      Production: {selectedTimelineNoReleaseLabel}
                    </>
                  ) : selectedTimelineComputed.productionReleaseDate ? (
                    <>
                      {" · "}
                      Production: {fmt(selectedTimelineComputed.productionReleaseDate)}
                    </>
                  ) : null}
                </p>
                {selectedTimelineComputed.bufferEnd &&
                selectedTimelineComputed.releaseDate &&
                Math.abs(
                  selectedTimelineComputed.bufferEnd.getTime() -
                    selectedTimelineComputed.releaseDate.getTime(),
                ) > 60_000 ? (
                  <p className="mt-1 text-[12px] text-slate-500">
                    Schedule work ends {fmt(selectedTimelineComputed.bufferEnd)} (last phase). UAT release can
                    differ when release-group alignment or Mark Progress freeze applies — use{" "}
                    <span className="font-semibold">Mark Progress Now</span> to refresh both together.
                  </p>
                ) : null}
                {pendingMarkProgressIds.has(selectedTimelineTask.id) ? (
                  <p className="mt-1 text-[12px] font-medium text-violet-800">
                    Need remark: this story needs Mark Progress Now to refresh Cur dates after hours/schedule edits.
                  </p>
                ) : null}
                {isEditor ? (
                  <label className="mt-2 flex items-center gap-2 text-[13px] font-medium text-slate-700">
                    <span>Replan from step:</span>
                    <select
                      className="field-input w-auto min-w-[13.5rem] px-2 py-1 text-[13px]"
                      value={replanStepSelectValue(selectedTimelineTask.replanFromStep)}
                      onChange={(event) =>
                        updateTask(selectedTimelineTask.id, {
                          replanFromStep: event.target.value as TaskReplanStep,
                        })
                      }
                    >
                      {replanStepOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <p className="mt-1 text-[12px] text-slate-500">
                  {selectedTimelineTask.replanFromStep === "Buffer"
                    ? "Legacy buffer-only replan — only buffer hours remain scheduled."
                    : replanStepOptions.find(
                        (option) => option.value === replanStepSelectValue(selectedTimelineTask.replanFromStep),
                      )?.hint}
                </p>
              </div>
              <button
                className="btn-secondary px-2 py-1 text-[13px]"
                title="Close the timeline"
                onClick={() => setSelectedTimelineTaskId(null)}
              >
                Close
              </button>
            </div>
            <div className="mb-3 flex flex-wrap gap-2 text-[13px]">
              {(selectedTimelineTask.integrationFlags?.needsDevOps ?? false) && (
                <span className="tag bg-violet-100 text-violet-800">DevOps Needed</span>
              )}
              {(selectedTimelineTask.integrationFlags?.needsCdc ?? false) && (
                <span className="tag bg-violet-100 text-violet-800">CDC Needed</span>
              )}
              {(selectedTimelineTask.integrationFlags?.needsDbSync ?? false) && (
                <span className="tag bg-violet-100 text-violet-800">DB Sync Needed</span>
              )}
              {(selectedTimelineTask.integrationFlags?.needsOtherSquad ?? false) && (
                <span className="tag bg-violet-100 text-violet-800">Other Squad Needed</span>
              )}
              {(selectedTimelineTask.integrationFlags?.needsThirdParty ?? false) && (
                <span className="tag bg-violet-100 text-violet-800">Third Party Needed</span>
              )}
            </div>
            <section className="mt-1">
              <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">Schedule flow</h4>
              <StoryPhaseFlow
                task={selectedTimelineComputed}
                currentPhase={modalCurrentPhase}
                phasePlan={storyPhasePlanFromTask(selectedTimelineTask)}
              />
            </section>
          </div>
        </div>
      )}
      {moStartDateModalTask ? (
        <MobileStartDateModal
          key={moStartDateModalTask.id}
          task={moStartDateModalTask}
          disabled={!isEditor}
          onClose={() => setMoStartDateModalId(null)}
          onSave={(moStartDate) => updateTask(moStartDateModalTask.id, { moStartDate })}
        />
      ) : null}
      {tagModalTask ? (
        <div
          className="fixed inset-0 z-[55] flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 pt-[min(12vh,6rem)]"
          onClick={() => {
            setTaskTagModalId(null);
            setTagInputDraft("");
          }}
          role="presentation"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="task-tags-title"
          >
            <h3 id="task-tags-title" className="text-lg font-semibold text-slate-900">
              Tags
            </h3>
            <p className="mt-1 truncate text-sm text-slate-600" title={(tagModalTask.storyName ?? "").trim() || tagModalTask.storyLink || tagModalTask.id}>
              {(tagModalTask.storyName ?? "").trim() || tagModalTask.storyLink || tagModalTask.id}
            </p>
            <div className="mt-3 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
              {(tagModalTask.tags ?? []).map((tag) => (
                <span
                  key={tag}
                  className="inline-flex max-w-full items-center gap-1 rounded-full border border-yellow-200/90 bg-yellow-50 px-2 py-1 text-[13px] font-medium text-yellow-900 shadow-sm"
                >
                  <span className="truncate">{tag}</span>
                  <button
                    type="button"
                    className="shrink-0 text-slate-600 hover:text-red-700"
                    aria-label={`Remove ${tag}`}
                    title={`Remove the "${tag}" tag`}
                    onClick={() =>
                      updateTask(tagModalTask.id, {
                        tags: (tagModalTask.tags ?? []).filter((item) => item !== tag),
                      })
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="mt-4 flex gap-2">
              <input
                className="field-input min-w-0 flex-1 text-sm"
                placeholder="New tag"
                maxLength={48}
                value={tagInputDraft}
                onChange={(event) => setTagInputDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    const next = tagInputDraft.trim();
                    if (!next) return;
                    const cur = tagModalTask.tags ?? [];
                    if (cur.includes(next) || cur.length >= 20) return;
                    updateTask(tagModalTask.id, { tags: [...cur, next] });
                    setTagInputDraft("");
                  }
                }}
              />
              <button
                type="button"
                className="btn-primary shrink-0 px-3 py-2 text-sm"
                title="Add the typed tag to this story"
                onClick={() => {
                  const next = tagInputDraft.trim();
                  if (!next) return;
                  const cur = tagModalTask.tags ?? [];
                  if (cur.includes(next) || cur.length >= 20) return;
                  updateTask(tagModalTask.id, { tags: [...cur, next] });
                  setTagInputDraft("");
                }}
              >
                Add
              </button>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                className="btn-secondary px-3 py-1.5 text-sm"
                title="Close the tags window"
                onClick={() => {
                  setTaskTagModalId(null);
                  setTagInputDraft("");
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {todoModalTask ? (
        <div
          className="fixed inset-0 z-[55] flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 pt-[min(10vh,5rem)]"
          onClick={() => setTaskTodoModalId(null)}
          role="presentation"
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="task-todo-title"
          >
            <h3 id="task-todo-title" className="text-lg font-semibold text-slate-900">
              Todo
            </h3>
            <p className="mt-1 truncate text-sm text-slate-600" title={(todoModalTask.storyName ?? "").trim() || todoModalTask.storyLink || todoModalTask.id}>
              {(todoModalTask.storyName ?? "").trim() || todoModalTask.storyLink || todoModalTask.id}
            </p>
            {splitTodoLines(todoModalDraft).length > 0 ? (
              <ul className="mt-4 max-h-48 list-inside list-disc space-y-1 overflow-y-auto text-sm text-slate-800">
                {splitTodoLines(todoModalDraft).map((line, index) => (
                  <li key={`${index}-${line.slice(0, 24)}`} className="pl-0.5">
                    {line}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-slate-500">No todo items yet. {isEditor ? "Add lines below (one per item)." : ""}</p>
            )}
            {isEditor ? (
              <label className="mt-4 block space-y-1">
                <span className="text-[13px] font-medium text-slate-600">Edit (one line per point)</span>
                <textarea
                  className="field-input min-h-[9rem] w-full resize-y font-mono text-sm"
                  placeholder={"e.g.\nAPI contract\nQA sign-off"}
                  value={todoModalDraft}
                  onChange={(event) => setTodoModalDraft(event.target.value)}
                />
              </label>
            ) : null}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="btn-secondary px-3 py-1.5 text-sm"
                title={isEditor ? "Close without saving todo changes" : "Close the todo list"}
                onClick={() => setTaskTodoModalId(null)}
              >
                {isEditor ? "Cancel" : "Close"}
              </button>
              {isEditor ? (
                <button
                  type="button"
                  className="btn-primary px-3 py-1.5 text-sm"
                  title="Save the todo list"
                  onClick={() => {
                    updateTask(todoModalTask.id, { taskNotes: todoModalDraft });
                    setTaskTodoModalId(null);
                  }}
                >
                  Save
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      {taskPendingDelete ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setTaskPendingDelete(null)}
          role="presentation"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-task-title"
          >
            <h3 id="delete-task-title" className="text-lg font-semibold text-slate-900">
              Remove task?
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              {(() => {
                const t = tasks.find((item) => item.id === taskPendingDelete);
                const label = t
                  ? (t.storyName ?? "").trim() || t.storyLink.trim() || t.id
                  : "This task";
                return `This will remove the task “${label}” from the planner. This cannot be undone.`;
              })()}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="btn-secondary px-3 py-1.5 text-sm"
                title="Keep the task"
                onClick={() => setTaskPendingDelete(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-danger px-3 py-1.5 text-sm"
                title="Remove this task from the planner (cannot be undone)"
                onClick={() => {
                  const id = taskPendingDelete;
                  removeTask(id);
                  setTaskPendingDelete(null);
                  if (id && taskTagModalId === id) {
                    setTaskTagModalId(null);
                    setTagInputDraft("");
                  }
                  if (id && taskTodoModalId === id) {
                    setTaskTodoModalId(null);
                  }
                  if (id && moStartDateModalId === id) {
                    setMoStartDateModalId(null);
                  }
                }}
              >
                Remove Task
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {isAddTaskOpen ? (
        <AddTaskModal
          sprints={boardOpenSprints}
          onCancel={() => setIsAddTaskOpen(false)}
          onConfirm={confirmAddTask}
        />
      ) : null}
      {isBulkAddOpen ? (
        <BulkAddTasksModal
          resources={resources}
          onCancel={() => setIsBulkAddOpen(false)}
          onConfirm={(rows) => {
            const newIds = addTasks(rows);
            setIsBulkAddOpen(false);
            if (newIds.length > 0) {
              setFocusTaskId(newIds[newIds.length - 1] ?? null);
            }
            openBulkAssigneesForNewTasks(newIds, "added");
          }}
        />
      ) : null}
      {groupStoriesTasks.length > 0 ? (
        <GroupStoriesModal
          storyCount={groupStoriesTasks.length}
          currentGroups={groupStoriesCurrentGroups}
          existingGroups={boardReleaseGroups}
          colorMap={releaseGroupColorMap}
          onClose={() => setGroupStoriesIds(null)}
          onSave={(group) => {
            const ids = groupStoriesTasks.map((task) => task.id);
            updateTasks(ids, { releaseGroup: group });
            setGroupStoriesIds(null);
            const storyText = ids.length === 1 ? "1 story" : `${ids.length} stories`;
            setActionFeedback(group ? `Grouped ${storyText} in "${group}".` : `Removed ${storyText} from their group.`);
          }}
        />
      ) : null}
      {commentsTask && commentsIssueKey ? (
        <StoryCommentsModal
          issueKey={commentsIssueKey}
          storyLink={commentsTask.storyLink}
          storyName={storyLabelForSync(commentsTask)}
          squadId={activeSquadId}
          canEdit={isEditor}
          onClose={closeComments}
        />
      ) : null}
      {jiraSprintChoices && jiraSprintChoices.length > 0 ? (
        <JiraSprintChoiceModal
          choices={jiraSprintChoices}
          onClose={() => setJiraSprintChoices(null)}
          onConfirm={(sprintIdByProject) => {
            const tasks = pendingJiraSprintAddTasks.current;
            setJiraSprintChoices(null);
            void postAddJiraSprints(tasks, sprintIdByProject);
          }}
        />
      ) : null}
      {bulkStatusTasks.length > 0 ? (
        <BulkStatusModal
          storyCount={bulkStatusTasks.length}
          currentStatuses={bulkStatusCurrent}
          statuses={taskStatuses}
          jiraLinkedCount={bulkStatusTasks.filter((task) => isTaskEligibleForJiraSync(task)).length}
          onClose={() => setBulkStatusIds(null)}
          onSave={(status) => {
            const changedIds = bulkStatusTasks.filter((task) => task.status !== status).map((task) => task.id);
            revealStatusInFilter(status);
            updateTasks(changedIds, { status });
            setBulkStatusIds(null);
            setActionFeedback(
              changedIds.length === 0
                ? `All selected stories are already "${status}".`
                : `Set "${status}" on ${changedIds.length} ${changedIds.length === 1 ? "story" : "stories"}.`,
            );
          }}
        />
      ) : null}
      {bulkAssignees && bulkAssigneesTasks.length > 0 ? (
        <BulkAssigneesModal
          key={bulkAssignees.openedAt}
          tasks={bulkAssigneesTasks}
          resources={resources}
          reason={bulkAssignees.reason}
          canEditBuffer={canManageSprintLifecycle}
          onClose={() => setBulkAssignees(null)}
          onSave={(patches) => {
            applyTaskPatches(patches);
            setBulkAssignees(null);
            setActionFeedback(
              `Updated ${patches.length} ${patches.length === 1 ? "story" : "stories"}.`,
            );
          }}
        />
      ) : null}
      {storyFieldsOpen && storyFieldsTask && typeof document !== "undefined"
        ? createPortal(
            <form
              ref={storyFieldsMenuRef}
              className="story-fields-menu-panel story-fields-menu-panel-portal"
              aria-label="Story name and link"
              style={{
                position: "fixed",
                top: storyFieldsMenuPos.top,
                left: storyFieldsMenuPos.left,
                width: storyFieldsMenuPos.width,
                zIndex: 1000,
              }}
              onSubmit={(event) => {
                event.preventDefault();
                commitOpenStoryFields(true);
              }}
            >
              <label className="story-fields-field">
                <span>Name</span>
                <input
                  disabled={!isEditor}
                  className="field-input w-full rounded-xl border-slate-500 px-2 py-1 text-[12px] font-semibold"
                  title={storyFieldsDraft.storyName || "Story name"}
                  placeholder="Story Name"
                  value={storyFieldsDraft.storyName}
                  onChange={(event) =>
                    setStoryFieldsDraft((current) => ({ ...current, storyName: event.target.value }))
                  }
                  autoFocus
                />
              </label>
              <label className="story-fields-field">
                <span>Link</span>
                <input
                  ref={(input) => {
                    linkInputsRef.current[storyFieldsTask.id] = input;
                  }}
                  disabled={!isEditor}
                  className="field-input w-full rounded-xl border-dashed border-blue-400 px-2 py-1 text-[12px]"
                  title={storyFieldsDraft.storyLink || STORY_LINK_HINT}
                  placeholder="https://…"
                  value={storyFieldsDraft.storyLink}
                  onChange={(event) =>
                    setStoryFieldsDraft((current) => ({ ...current, storyLink: event.target.value }))
                  }
                />
                <span className="text-[10px] font-normal normal-case tracking-normal text-slate-500">
                  {STORY_LINK_HINT}
                </span>
              </label>
              {isEditor ? (
                <div className="flex justify-end gap-1.5 pt-0.5">
                  <button
                    type="button"
                    className="rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                    title="Close without changing the story name or link"
                    onClick={() => setStoryFieldsOpen(null)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn-primary px-2.5 py-1 text-[11px]" title="Save the story name and link">
                    Save
                  </button>
                </div>
              ) : null}
            </form>,
            document.body,
          )
        : null}
      <ResourceInsightModal resourceName={insightResourceName} onClose={() => setInsightResourceName(null)} />
    </div>
  );
}
