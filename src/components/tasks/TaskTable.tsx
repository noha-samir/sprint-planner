"use client";

/** Dashboard task table: the sprint's stories, their hours, people and Jira actions. */
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useSession } from "next-auth/react";
import { sessionCapabilities } from "@/lib/access/control";
import { parseJiraIssueKey, listBoardOpenSprints, taskMatchesJiraSprintFilter, type JiraSprintFilter, isTaskEligibleForJiraPull, isTaskEligibleForJiraSync, listBulkSyncLeftOutStories, resolveTaskForJiraSync, listJiraPendingChanges, type JiraPendingChange, PULL_SUGGEST_INTERVAL_MS, storiesSafeToSuggestPull, tasksEligibleForPullSuggestion, tasksForSuggestedPull } from "@/lib/tracker/shared";
import {
  buildIssueTypeFilterOptions,
  effectiveIssueType,
  isParentlessPlannerTask,
  taskMatchesIssueTypeFilter,
} from "@/lib/planner/taskIssueFilters";
import { getPlannerServerReadySquadId, subscribePlannerServerReady } from "@/lib/planner/plannerServerReady";
import { getCurrentStoryPhase } from "@/lib/scheduler/currentPhase";
import { getTasksNeedingRemark } from "@/lib/planner/pendingMarkProgress";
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
import { taskMatchesBoardSearch } from "@/lib/planner/boardSearch";
import { gatherZeroHourTickets } from "@/lib/planner/zeroHourTickets";
import { buildReleaseGroupColorMap } from "@/lib/planner/releaseGroupColors";
import {
  resourceDisplayName,
  isBlockedEngineeringAssignee,
} from "@/lib/planner/resourceIdentity";
import { schedule } from "@/lib/scheduler/engine";
import {
  type Resource,
  type Task,
} from "@/lib/scheduler/types";
import { useSquadPeople } from "@/components/resources/useSquadPeople";
import { filterAssignableResources } from "@/lib/planner/assignableResources";
import type { BulkAssigneesReason } from "@/components/tasks/BulkAssigneesModal";
import type { JiraSprintChoice } from "@/components/tasks/JiraSprintChoiceModal";
import { prefetchStoryComments } from "@/components/tasks/storyCommentsCache";
import { normalizeReleaseGroup } from "@/lib/scheduler/releaseGroups";
import { hasMissingAssignees } from "@/lib/planner/bulkAssignees";
import { markProgressTaskIds } from "@/lib/planner/markProgressScope";
import { JiraPullSuggestBanner } from "@/components/sync/JiraPullSuggestBanner";
import { JiraSyncBanner } from "@/components/sync/JiraSyncBanner";
import { JiraSyncLoadingScreen } from "@/components/sync/JiraSyncLoadingScreen";
import {
  JiraPushConflictDialog,
  type JiraPushConflictChoice,
  type JiraPushConflictStory,
} from "@/components/sync/JiraPushConflictDialog";
import { activeSprintTasks } from "@/store/taskRules";
import { usePlannerStore } from "@/store/usePlannerStore";
import { useBoardSettings } from "@/lib/settings/boardSettingsClient";
import { useJiraSyncStore } from "@/store/useJiraSyncStore";
import {
  DEFAULT_TASK_STATUS,
  buildStatusFilterOptions,
  defaultVisibleStatusFilter,
  isHiddenByDefaultStatusFilter,
  noReleaseDateLabel,
} from "@/lib/scheduler/taskStatus";
import dynamic from "next/dynamic";

/** Dialogs load on first open, so their code stays out of the dashboard's first download. */
const MarkProgressDialog = dynamic(() => import("@/components/tasks/MarkProgressDialog").then((mod) => mod.MarkProgressDialog));
const ZeroHourTicketsDialog = dynamic(() => import("@/components/tasks/ZeroHourTicketsDialog").then((mod) => mod.ZeroHourTicketsDialog));
const JiraPushConfirmDialog = dynamic(() => import("@/components/sync/JiraPushConfirmDialog").then((mod) => mod.JiraPushConfirmDialog));

import {
  COMMENTS_PREFETCH_DELAY_MS,
  DETAILS_ESTIMATE_COLUMNS,
  PM_REFRESH_DEBOUNCE_MS,
  defaultVisibleStatuses,
  openAssigneeInsight,
  pendingChangesSignature,
  storyDisplayName,
  type AssigneePickerKind,
  type AssigneePickerOpen,
  type BulkStorySubmenu,
  type PullSuggestModel,
} from "./taskTable/helpers";
import {
  TableHeaderToggle,
} from "./taskTable/parts";
import {
  checkRemoteJiraChanges,
  searchMissingJiraStories,
} from "./taskTable/jiraRequests";
import { runJiraPullForTasks } from "./taskTable/jiraSync";
import { TaskRow } from "./taskTable/TaskRow";
import { TaskTableToolbar, type TaskTableToolbarContext } from "./taskTable/TaskTableToolbar";
import { useJiraPushPull } from "./taskTable/jiraPushPull";
import { useSelectionActions } from "./taskTable/selectionActions";
import { TaskTableDialogs, type TaskTableDialogsContext } from "./taskTable/TaskTableDialogs";
import { TaskTableHead, type TaskTableHeadContext } from "./taskTable/TaskTableHead";
import type { TaskRowContext } from "./taskTable/rowContext";
import { FloatingToast } from "@/components/layout/FloatingToast";

/** Main sprint table on the dashboard. */
export function TaskTable() {
  const { data: session } = useSession();
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const hasHydrated = usePlannerStore((state) => state.hasHydrated);
  const caps = sessionCapabilities(session, activeSquadId);
  const isEditor = Boolean(caps?.canWrite);
  const canManageSprintLifecycle = Boolean(caps?.canManageSprintLifecycle);
  const tasks = usePlannerStore((state) => state.tasks);
  const resources = usePlannerStore((state) => state.resources);
  const rosterPeople = useSquadPeople();
  const assignableResources = useMemo(
    () => filterAssignableResources(resources, rosterPeople?.people ?? []),
    [resources, rosterPeople],
  );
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
  const plannerReadySquadId = useSyncExternalStore(
    subscribePlannerServerReady,
    getPlannerServerReadySquadId,
    getPlannerServerReadySquadId,
  );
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
  useLayoutEffect(() => {
    storyFieldsDraftRef.current = storyFieldsDraft;
  });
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
  const { storyStatuses } = useBoardSettings();
  const statusNames = useMemo(() => storyStatuses.map((status) => status.name), [storyStatuses]);
  // The saved status list arrived or changed: start from its default filter (during render, not in an effect).
  const [statusCatalogSeen, setStatusCatalogSeen] = useState(storyStatuses);
  if (statusCatalogSeen !== storyStatuses) {
    setStatusCatalogSeen(storyStatuses);
    setVisibleStatuses(defaultVisibleStatusFilter(storyStatuses.map((status) => status.name)));
  }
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
  /** Row order frozen when the "needs push" filter turns on, so rows do not jump while you push them. */
  const [unpushedOrder, setUnpushedOrder] = useState<string[] | null>(null);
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

  // No squad open: no PM names (reset during render, not in an effect).
  const [pmNamesSquadId, setPmNamesSquadId] = useState(activeSquadId);
  if (pmNamesSquadId !== activeSquadId) {
    setPmNamesSquadId(activeSquadId);
    if (!activeSquadId) {
      setSquadPmNames([]);
      setSquadPmReady(false);
    }
  }

  useEffect(() => {
    if (!activeSquadId) return;
    let cancelled = false;
    const loadSquadPms = async () => {
      try {
        const response = await fetch(`/api/squads/pms?squadId=${encodeURIComponent(activeSquadId)}`, {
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

  // Jira keys whose PM flag was already refreshed for the open squad (all keys refresh once per squad open).
  const pmRefreshedRef = useRef<{ squadId: string | null; keys: Set<string> }>({ squadId: null, keys: new Set() });

  useEffect(() => {
    if (!activeSquadId || !issueKeyFingerprint) return;
    let cancelled = false;
    const refreshPmFlags = async () => {
      if (pmRefreshedRef.current.squadId !== activeSquadId) {
        pmRefreshedRef.current = { squadId: activeSquadId, keys: new Set() };
      }
      const refreshed = pmRefreshedRef.current.keys;
      // Only ask Jira about links that are new since the last refresh.
      const issueKeys = issueKeyFingerprint.split(",").filter((key) => key && !refreshed.has(key));
      if (issueKeys.length === 0) return;
      try {
        const response = await fetch("/api/squads/pms/story-flags", {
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
        for (const key of issueKeys) refreshed.add(key);
        const { tasks: latest, applyTaskPatches } = usePlannerStore.getState();
        const patches: Array<{ id: string; patch: { isPmStory: boolean } }> = [];
        for (const task of latest) {
          const key = parseJiraIssueKey(task.storyLink);
          if (!key || !Object.prototype.hasOwnProperty.call(flags, key)) continue;
          const next = Boolean(flags[key]);
          if (Boolean(task.isPmStory) !== next) patches.push({ id: task.id, patch: { isPmStory: next } });
        }
        // One store update (one re-render, one autosave) instead of one per task.
        if (patches.length > 0) applyTaskPatches(patches);
      } catch {
        // Keep existing flags when Jira refresh is unavailable.
      }
    };
    // Wait until link edits settle so typing a link does not call Jira on every keystroke.
    const timer = setTimeout(() => void refreshPmFlags(), PM_REFRESH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeSquadId, issueKeyFingerprint]);

  const feOptions = assignableResources.filter(
    (item) => item.type === "FE" && !isBlockedEngineeringAssignee(item.name, resources),
  );
  const beOptions = assignableResources.filter(
    (item) => item.type === "BE" && !isBlockedEngineeringAssignee(item.name, resources),
  );
  const mobileOptions = assignableResources.filter(
    (item) => item.type === "MO" && !isBlockedEngineeringAssignee(item.name, resources),
  );
  const qcOptions = assignableResources.filter(
    (item) => item.type === "QC" && !isBlockedEngineeringAssignee(item.name, resources),
  );
  const pmOptions = assignableResources.filter((item) => item.type === "PM");
  const borrowedAssigneeNames = useMemo(
    () => new Set((config.borrowedPeople ?? []).map((name) => name.trim().toLowerCase())),
    [config.borrowedPeople],
  );
  const renderSquadAssigneeOptions = (options: Resource[], selected: string[], assign: (name: string) => void) => {
    const ours: Resource[] = [];
    const others: Resource[] = [];
    for (const item of options) {
      if (borrowedAssigneeNames.has(item.name.trim().toLowerCase())) others.push(item);
      else ours.push(item);
    }
    const section = (label: string, people: Resource[]) => {
      if (people.length === 0) return null;
      return (
        <div key={label}>
          <div className="assignee-picker-group-label">{label}</div>
          {people.map((item) => (
            <label key={item.name} className="assignee-picker-option">
              <input type="checkbox" checked={selected.includes(item.name)} onChange={() => assign(item.name)} />
              <button
                type="button"
                className="assignee-picker-option-name"
                title={`${item.name} — planned hours`}
                onClick={() => openAssigneeInsight(item.name, resources, setInsightResourceName)}
              >
                {resourceDisplayName(item)}
              </button>
            </label>
          ))}
        </div>
      );
    };
    return (
      <>
        {section("This squad", ours)}
        {section("Other squads", others)}
      </>
    );
  };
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

  // Closing the bulk story menu also closes its submenu (during render, not in an effect).
  if (!isBulkStoryMenuOpen && bulkStorySubmenu !== null) setBulkStorySubmenu(null);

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

    // The previous run's cleanup already cleared the suggestion.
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
      await runJiraPullForTasks(squadId, tasksToPull, resources, {
        skippedCount,
        discoverWarning: found.warning ?? found.error,
        headlinePrefix: importedLine,
        forceSave: addedTaskIds.length > 0,
        addedTaskIds,
      });
      openBulkAssigneesForNewTasks(addedTaskIds, "jira");
    })();
  };

   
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
    if (needsPushFilterActive && unpushedOrder && unpushedOrder.length > 0) {
      return sortTasksByFrozenOrder(filtered, unpushedOrder);
    }
    return sorted;
  }, [tasks, safeResult.tasks, visibleStatuses, jiraSprintFilter, ownerBucketSet, teamPeopleMatchSet, pmPeopleMatchSet, typeFilter, kindFilter, needsPushFilterActive, pendingJiraChangesById, dashboardSort, squadPmNames, resources, boardSearch, unpushedOrder]);

   
  const orderedTaskIds = useMemo(() => orderedTasks.map((task) => task.id), [orderedTasks]);
  // Freeze the order on the first render with the filter on; forget it when the filter turns off.
  if (!needsPushFilterActive && unpushedOrder !== null) {
    setUnpushedOrder(null);
  } else if (needsPushFilterActive && unpushedOrder === null) {
    setUnpushedOrder(orderedTaskIds);
  }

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
     
    [orderedTasks],
  );

   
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

  // Keep the open popovers next to their trigger while the page scrolls or resizes.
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

  const {
    pushTasksToJira,
    bulkSyncToJira,
    importDiscoveredStories,
    bulkPullFromJira,
  } = useJiraPushPull({
    runAfterBulkMenuClose,
    activeSquadId,
    getTaskForJiraSync,
    setJiraSyncPreparing,
    askPushConflict,
    resources,
    askPushConfirm,
    orderedTasks,
    selectedTaskIdSet,
    visibleStatuses,
    setVisibleStatuses,
    addTasks,
    setFocusTaskId,
    openBulkAssigneesForNewTasks,
  });
  const {
    postAddJiraSprints,
    addSelectedJiraSprints,
    clearSelectedJiraSprints,
    toggleJiraUpdatesForSelected,
    setBufferHoursForSelected,
    copyStoryLinksForSelected,
    addTagForSelected,
    openGroupStoriesForSelected,
    openBulkStatusForSelected,
    addTodoForSelected,
    revertTaskToJira,
    removeSelectedTasks,
    selectedJiraUpdatesVisible,
  } = useSelectionActions({
    closeBulkStoryMenu,
    orderedTasks,
    selectedTaskIdSet,
    setExpandedJiraTaskIds,
    visibleSelectedCount,
    expandedJiraTaskIdSet,
    updateTasks,
    activeSquadId,
    setJiraSyncPreparing,
    setActionFeedback,
    setJiraSprintChoices,
    isEditor,
    selectedTasks,
    pendingJiraSprintAddTasks,
    canManageSprintLifecycle,
    runAfterBulkMenuClose,
    setTagInputDraft,
    setTaskTagModalId,
    updateTask,
    setGroupStoriesIds,
    setBulkStatusIds,
    setTodoModalDraft,
    setTaskTodoModalId,
    jiraSyncInProgress,
    resources,
    setTaskPendingDelete,
    removeTask,
    setSelectedTaskIds,
  });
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

  const taskTableHeadContext: TaskTableHeadContext = {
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
  };
  const taskRowContext: TaskRowContext = {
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
  };
  const taskTableDialogsContext: TaskTableDialogsContext = {
    selectedTimelineTask,
    selectedTimelineComputed,
    selectedTimelineNoReleaseLabel,
    pendingMarkProgressIds,
    isEditor,
    modalCurrentPhase,
    updateTask,
    setSelectedTimelineTaskId,
    moStartDateModalTask,
    setMoStartDateModalId,
    tagModalTask,
    tagInputDraft,
    setTagInputDraft,
    setTaskTagModalId,
    todoModalTask,
    todoModalDraft,
    setTodoModalDraft,
    setTaskTodoModalId,
    taskPendingDelete,
    tasks,
    setTaskPendingDelete,
    removeTask,
    taskTagModalId,
    taskTodoModalId,
    moStartDateModalId,
    isAddTaskOpen,
    boardOpenSprints,
    setIsAddTaskOpen,
    confirmAddTask,
    isBulkAddOpen,
    assignableResources,
    setIsBulkAddOpen,
    addTasks,
    setFocusTaskId,
    openBulkAssigneesForNewTasks,
    groupStoriesTasks,
    groupStoriesCurrentGroups,
    boardReleaseGroups,
    releaseGroupColorMap,
    setGroupStoriesIds,
    updateTasks,
    setActionFeedback,
    commentsTask,
    commentsIssueKey,
    activeSquadId,
    closeComments,
    jiraSprintChoices,
    setJiraSprintChoices,
    pendingJiraSprintAddTasks,
    postAddJiraSprints,
    bulkStatusTasks,
    bulkStatusCurrent,
    statusNames,
    setBulkStatusIds,
    revealStatusInFilter,
    bulkAssignees,
    bulkAssigneesTasks,
    resources,
    canManageSprintLifecycle,
    setBulkAssignees,
    applyTaskPatches,
    storyFieldsOpen,
    storyFieldsTask,
    storyFieldsMenuRef,
    storyFieldsMenuPos,
    commitOpenStoryFields,
    storyFieldsDraft,
    setStoryFieldsDraft,
    linkInputsRef,
    setStoryFieldsOpen,
    insightResourceName,
    setInsightResourceName,
  };
  const taskTableToolbarContext: TaskTableToolbarContext = {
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
  };
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden">
      <TaskTableToolbar ctx={taskTableToolbarContext} />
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
        <FloatingToast>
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
        </FloatingToast>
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
          <TaskTableHead ctx={taskTableHeadContext} />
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
            {orderedTasks.map((task, taskIndex) => (
              <TaskRow key={task.id} task={task} taskIndex={taskIndex} ctx={taskRowContext} />
            ))}
          </tbody>
        </table>
      </div>
      <TaskTableDialogs ctx={taskTableDialogsContext} />
    </div>
  );
}
