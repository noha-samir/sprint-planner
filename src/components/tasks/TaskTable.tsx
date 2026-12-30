"use client";

/** Dashboard task table: the sprint's stories, their hours, people and Jira actions. */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { sessionCapabilities } from "@/lib/access/control";
import { parseJiraIssueKey, listBoardOpenSprints, taskMatchesJiraSprintFilter, type JiraSprintFilter, isTaskEligibleForJiraPull, isTaskEligibleForJiraSync, resolveTaskForJiraSync, tasksForSuggestedPull, buildJiraIssueBrowseUrl } from "@/lib/tracker/shared";
import {
  effectiveIssueType,
  isParentlessPlannerTask,
  taskMatchesIssueTypeFilter,
} from "@/lib/planner/taskIssueFilters";
import { getCurrentStoryPhase } from "@/lib/scheduler/currentPhase";
import { getTasksNeedingRemark } from "@/lib/planner/pendingMarkProgress";
import {
  sortTasksByFrozenOrder,
  sortTasksForDashboard,
  type DashboardSortMode,
} from "@/lib/planner/dashboardTaskOrder";
import { isOwnerPmStory } from "@/lib/planner/pmStoryFlag";
import { listOwnerPeopleGroups, taskMatchesOwnerBuckets } from "@/lib/planner/ownerPeopleFilter";
import { taskMatchesBoardSearch } from "@/lib/planner/boardSearch";
import { groupZeroHourTicketsByStory } from "@/lib/planner/zeroHourTickets";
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
import { JiraPushConflictDialog } from "@/components/sync/JiraPushConflictDialog";
import { activeSprintTasks } from "@/store/taskRules";
import { usePlannerStore } from "@/store/usePlannerStore";
import { useJiraSyncStore } from "@/store/useJiraSyncStore";
import { DEFAULT_TASK_STATUS, isBlockedTaskStatus, noReleaseDateLabel } from "@/lib/scheduler/taskStatus";
import dynamic from "next/dynamic";

/** Dialogs load on first open, so their code stays out of the dashboard's first download. */
const MarkProgressDialog = dynamic(() => import("@/components/tasks/MarkProgressDialog").then((mod) => mod.MarkProgressDialog));
const ZeroHourTicketsDialog = dynamic(() => import("@/components/tasks/ZeroHourTicketsDialog").then((mod) => mod.ZeroHourTicketsDialog));
const JiraPushConfirmDialog = dynamic(() => import("@/components/sync/JiraPushConfirmDialog").then((mod) => mod.JiraPushConfirmDialog));
const JiraTransitionHoursDialog = dynamic(() =>
  import("@/components/sync/JiraTransitionHoursDialog").then((mod) => mod.JiraTransitionHoursDialog),
);
const StoryUpdatesDialog = dynamic(() => import("@/components/tasks/StoryUpdatesDialog").then((mod) => mod.StoryUpdatesDialog));
const BlockedSubtasksDialog = dynamic(() =>
  import("@/components/tasks/BlockedSubtasksDialog").then((mod) => mod.BlockedSubtasksDialog),
);

import {
  COMMENTS_PREFETCH_DELAY_MS,
  DETAILS_ESTIMATE_COLUMNS,
  openAssigneeInsight,
  storyDisplayName,
  type AssigneePickerKind,
} from "./taskTable/helpers";
import {
  TableHeaderToggle,
} from "./taskTable/parts";
import { searchMissingJiraStories } from "./taskTable/jiraRequests";
import { runJiraPullForTasks } from "./taskTable/jiraSync";
import { TaskRow } from "./taskTable/TaskRow";
import { TaskTableToolbar, type TaskTableToolbarContext } from "./taskTable/TaskTableToolbar";
import { useJiraPushPull } from "./taskTable/jiraPushPull";
import { useSelectionActions } from "./taskTable/selectionActions";
import { useAssigneePicker } from "./taskTable/useAssigneePicker";
import { useBulkStoryMenu } from "./taskTable/useBulkStoryMenu";
import { useJiraPushPrompts } from "./taskTable/useJiraPushPrompts";
import { useMobileOptionsMenu } from "./taskTable/useMobileOptionsMenu";
import { useNeedsPush } from "./taskTable/useNeedsPush";
import { useOwnerFilter } from "./taskTable/useOwnerFilter";
import { usePullSuggestion } from "./taskTable/usePullSuggestion";
import { useJiraSquadCheck } from "./taskTable/useJiraSquadCheck";
import { OtherSquadRemovedToast } from "./taskTable/OtherSquadRemovedToast";
import { useSquadPmFlags } from "./taskTable/useSquadPmFlags";
import { useStatusTypeFilters } from "./taskTable/useStatusTypeFilters";
import { useStoryFieldsMenu } from "./taskTable/useStoryFieldsMenu";
import { useStoryUpdates } from "./taskTable/useStoryUpdates";
import {
  blockedSubtaskRows,
  needsBlockedQuestion,
  sortTasksByLastUpdate,
  staleUpdateDays,
} from "@/lib/storyUpdates/shared";
import { safeStoryHref } from "@/lib/ui/safeStoryHref";
import { TaskTableDialogs, type TaskTableDialogsContext } from "./taskTable/TaskTableDialogs";
import { TaskTableHead, type TaskTableHeadContext } from "./taskTable/TaskTableHead";
import type { TaskRowContext } from "./taskTable/rowContext";
import { FloatingToast } from "@/components/layout/FloatingToast";
import { showAlert } from "@/lib/ui/appDialog";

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
  const {
    pushConflict,
    pushConfirm,
    transitionHours,
    askPushConflict,
    resolvePushConflict,
    askPushConfirm,
    resolvePushConfirm,
    askTransitionHours,
    resolveTransitionHours,
  } = useJiraPushPrompts();
  const { pullSuggest, dismissPullSuggestion } = usePullSuggestion({ isEditor, hasHydrated, activeSquadId });
  const { removedStories, refusedLinks, dismissSquadNotice } = useJiraSquadCheck({ isEditor, hasHydrated, activeSquadId });
  const [isMarkingProgress, setIsMarkingProgress] = useState(false);
  const [markProgressOpen, setMarkProgressOpen] = useState(false);
  const [zeroHourOpen, setZeroHourOpen] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [expandedJiraTaskIds, setExpandedJiraTaskIds] = useState<string[]>([]);
  const [expandedDetailsTaskIds, setExpandedDetailsTaskIds] = useState<string[]>([]);
  const [detailsColumnsOpen, setDetailsColumnsOpen] = useState(false);
  const [subtaskStatusesVisible, setSubtaskStatusesVisible] = useState(false);
  const [expandedSubtaskTaskIds, setExpandedSubtaskTaskIds] = useState<string[]>([]);
  const { mobileOptionsOpen, setMobileOptionsOpen, mobileOptionsPanelRef, mobileOptionsPos, positionMobileOptions } =
    useMobileOptionsMenu();
  const {
    storyFieldsOpen,
    setStoryFieldsOpen,
    storyFieldsDraft,
    setStoryFieldsDraft,
    storyFieldsMenuRef,
    storyFieldsMenuPos,
    commitOpenStoryFields,
  } = useStoryFieldsMenu(updateTask);
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  const {
    isBulkStoryMenuOpen,
    setIsBulkStoryMenuOpen,
    bulkStorySubmenu,
    bulkStoryMenuRef,
    bulkStoryMenuPanelRef,
    bulkStoryButtonRef,
    bulkStoryMenuPos,
    closeBulkStoryMenu,
    toggleBulkStorySubmenu,
    runAfterBulkMenuClose,
  } = useBulkStoryMenu();
  const { assigneePickerOpen, setAssigneePickerOpen, positionAssigneePicker, renderTablePickerPortal } =
    useAssigneePicker();
  const {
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
  } = useStatusTypeFilters(tasks);
  const [jiraSprintFilter, setJiraSprintFilter] = useState<JiraSprintFilter>("open");
  const {
    ownerBuckets,
    setOwnerBuckets,
    ownerPeople,
    setOwnerPeople,
    teamPeopleGroups,
    pmPeopleGroups,
    pickedTeamPeople,
    pickedPmPeople,
    teamPeopleMatchSet,
    pmPeopleMatchSet,
    ownerPeopleMatchSet,
    ownerBucketSet,
    ownerFilterSummary,
    ownerFilterHint,
    clearOwnerFilter,
    toggleOwnerBucket,
    clearScopePeople,
    toggleOwnerPerson,
    assigneeTagClass,
  } = useOwnerFilter(resources);
  const { squadPmNames, squadPmReady } = useSquadPmFlags(activeSquadId, tasks);
  const [kindFilter, setKindFilter] = useState<"all" | "stories" | "standalone">("all");
  const [boardSearch, setBoardSearch] = useState("");
  const [dashboardSort, setDashboardSort] = useState<DashboardSortMode>("default");
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const [needsPushOnly, setNeedsPushOnly] = useState(false);
  const [staleUpdatesOnly, setStaleUpdatesOnly] = useState(false);
  const [updatesTaskId, setUpdatesTaskId] = useState<string | null>(null);
  const [blockedTaskId, setBlockedTaskId] = useState<string | null>(null);
  const [typeFilterOpen, setTypeFilterOpen] = useState(false);
  const [ownerFilterOpen, setOwnerFilterOpen] = useState(false);
  const [kindFilterOpen, setKindFilterOpen] = useState(false);
  const [tasksMenuOpen, setTasksMenuOpen] = useState(false);
  const typeFilterRef = useRef<HTMLDivElement | null>(null);
  const ownerFilterRef = useRef<HTMLDivElement | null>(null);
  const kindFilterRef = useRef<HTMLDivElement | null>(null);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);
  const tasksMenuRef = useRef<HTMLDivElement | null>(null);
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
  }, [sprintBoardGeneration, setVisibleStatuses]);

  useEffect(() => {
    if (!actionFeedback) {
      return;
    }
    const timer = window.setTimeout(() => setActionFeedback(null), 5000);
    return () => window.clearTimeout(timer);
  }, [actionFeedback]);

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
  const { pendingJiraChangesById, needsPushCount, needsPushToolbarHint } = useNeedsPush(tasks, isEditor, needsPushOnly);
  const needsPushFilterActive = needsPushOnly;
  const storyUpdates = useStoryUpdates(activeSquadId);
  const staleUpdateDaysById = useMemo(() => {
    const byId = new Map<string, number>();
    for (const task of tasks) {
      const days = staleUpdateDays(task, storyUpdates.lastUpdateAtByTask.get(task.id), storyUpdates.now, config);
      if (days !== null) byId.set(task.id, days);
    }
    return byId;
  }, [tasks, storyUpdates.lastUpdateAtByTask, storyUpdates.now, config]);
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
  }, [setAssigneePickerOpen, setIsBulkStoryMenuOpen, setStoryFieldsOpen]);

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
    if (staleUpdatesOnly) setStaleUpdatesOnly(false);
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

  const kindFilterSummary =
    kindFilter === "stories" ? "Stories" : kindFilter === "standalone" ? "Standalone" : "";
  const jiraSprintFilterSummary =
    jiraSprintFilter === "open" ? "Open" : jiraSprintFilter === "none" ? "None" : "All";
  const boardOpenSprints = useMemo(() => listBoardOpenSprints(tasks), [tasks]);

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

  const getTaskForJiraSync = (taskId: string): Task | null => {
    const fresh = usePlannerStore.getState().tasks.find((item) => item.id === taskId);
    if (!fresh) {
      return null;
    }
    return resolveTaskForJiraSync(fresh, linkInputsRef.current[taskId]?.value);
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
    setStaleUpdatesOnly(false);
    setJiraSprintFilter("open");
    setVisibleStatuses(defaultVisibleStatusOptions);
    setTypeFilter([...typeFilterOptions]);
    setOwnerBuckets([]);
    setOwnerPeople([]);
    setKindFilter("all");
    setBoardSearch("");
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
    dismissPullSuggestion();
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
        await showAlert({
          title: found.error ? "Could not search Jira" : "Nothing to pull",
          message: found.error || "No changed stories to pull, and no new tickets to add.",
        });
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
      if (staleUpdatesOnly && !staleUpdateDaysById.has(task.id)) return false;
      return true;
    });
    const releaseDateById = new Map(
      safeResult.tasks.map((item) => [item.id, item.releaseDate] as const),
    );
    const sorted =
      dashboardSort === "lastUpdate"
        ? sortTasksByLastUpdate(sortTasksForDashboard(filtered, releaseDateById, "default"), storyUpdates.lastUpdateAtByTask)
        : sortTasksForDashboard(filtered, releaseDateById, dashboardSort);
    if (needsPushFilterActive && unpushedOrder && unpushedOrder.length > 0) {
      return sortTasksByFrozenOrder(filtered, unpushedOrder);
    }
    return sorted;
  }, [tasks, safeResult.tasks, visibleStatuses, jiraSprintFilter, ownerBucketSet, teamPeopleMatchSet, pmPeopleMatchSet, typeFilter, kindFilter, needsPushFilterActive, pendingJiraChangesById, dashboardSort, squadPmNames, resources, boardSearch, unpushedOrder, staleUpdatesOnly, staleUpdateDaysById, storyUpdates.lastUpdateAtByTask]);

   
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
    setStaleUpdatesOnly(false);
    setJiraSprintFilter("all");
    setVisibleStatuses([...statusFilterOptions]);
    setTypeFilter([...typeFilterOptions]);
    setOwnerBuckets([]);
    setOwnerPeople([]);
    setKindFilter("all");
    setBoardSearch("");
  };

  /** "No update for a while" on: every open story with no update for 5+ working days, whatever the other filters. */
  const toggleStaleUpdatesFilter = () => {
    setIsSprintFilterOpen(false);
    setIsStatusFilterOpen(false);
    setTypeFilterOpen(false);
    setOwnerFilterOpen(false);
    setKindFilterOpen(false);
    setIsSortMenuOpen(false);
    if (staleUpdatesOnly) {
      restoreDefaultBoardFilters();
      return;
    }
    setStaleUpdatesOnly(true);
    setNeedsPushOnly(false);
    setJiraSprintFilter("all");
    setVisibleStatuses([...statusFilterOptions]);
    setTypeFilter([...typeFilterOptions]);
    setOwnerBuckets([]);
    setOwnerPeople([]);
    setKindFilter("all");
    setBoardSearch("");
  };

  const updatesTask = updatesTaskId ? tasks.find((task) => task.id === updatesTaskId) ?? null : null;
  const closeUpdates = useCallback(() => setUpdatesTaskId(null), []);
  const blockedTask = blockedTaskId ? tasks.find((task) => task.id === blockedTaskId) ?? null : null;
  const blockedRows = blockedTask ? blockedSubtaskRows(blockedTask) : [];
  const closeBlocked = useCallback(() => setBlockedTaskId(null), []);
  const blockedReason = !blockedTask
    ? "notEm"
    : isBlockedTaskStatus(blockedTask.status)
      ? "storyBlocked"
      : !canManageSprintLifecycle
        ? "notEm"
        : needsBlockedQuestion(blockedTask, storyUpdates.blockedAcks[blockedTask.id])
          ? "ask"
          : "answeredNo";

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
    askTransitionHours,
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
    storyUpdates,
    staleUpdateDaysById,
    setUpdatesTaskId,
    setBlockedTaskId,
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
    staleUpdatesCount: staleUpdateDaysById.size,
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
      <OtherSquadRemovedToast removed={removedStories} refused={refusedLinks} onDismiss={dismissSquadNotice} />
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
      {transitionHours ? (
        <JiraTransitionHoursDialog
          stories={transitionHours.stories}
          problems={transitionHours.problems}
          onChoose={resolveTransitionHours}
        />
      ) : null}
      {updatesTask ? (
        <StoryUpdatesDialog
          storyName={storyDisplayName(updatesTask)}
          updates={storyUpdates.updatesByTask.get(updatesTask.id) ?? []}
          currentEmail={session?.user?.email ?? ""}
          canModerate={canManageSprintLifecycle}
          staleDays={staleUpdateDaysById.get(updatesTask.id) ?? null}
          onAdd={(text) => storyUpdates.addUpdate(updatesTask.id, text)}
          onDelete={storyUpdates.deleteUpdate}
          onClose={closeUpdates}
        />
      ) : null}
      {blockedTask && blockedRows.length > 0 ? (
        <BlockedSubtasksDialog
          storyName={storyDisplayName(blockedTask)}
          rows={blockedRows}
          subtaskHref={(key) => safeStoryHref(buildJiraIssueBrowseUrl(blockedTask.storyLink, key))}
          reason={blockedReason}
          onBlock={() => {
            revealStatusInFilter("Blocked");
            updateTask(blockedTask.id, { status: "Blocked" });
          }}
          onKeep={() => storyUpdates.answerBlockedNo(blockedTask.id, blockedRows.map((row) => row.key))}
          onClose={closeBlocked}
        />
      ) : null}
      {zeroHourOpen ? (
        <ZeroHourTicketsDialog groups={groupZeroHourTicketsByStory(tasks)} onClose={() => setZeroHourOpen(false)} />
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
