/** Handlers for Push to Jira and Pull from Jira on the dashboard. */

import { subtaskFinalCandidates, parseJiraIssueKey, isTaskEligibleForJiraPull, isTaskEligibleForJiraSync, listBulkSyncLeftOutStories, JIRA_SYNC_ADDED_TAG, type RemoteChangedTask, formatBulkSyncConfirmMessage, formatJiraStatusJumpWarning, jiraStatusJump, formatBulkPullConfirmMessage } from "@/lib/tracker/shared";
import {
  type Resource,
  type Task,
} from "@/lib/scheduler/types";
import type { BulkAssigneesReason } from "@/components/tasks/BulkAssigneesModal";
import {
  type JiraPushConflictChoice,
  type JiraPushConflictStory,
} from "@/components/sync/JiraPushConflictDialog";
import type {
  PushProblemView,
  TransitionHoursChoice,
  TransitionHoursStoryView,
} from "@/components/sync/JiraTransitionHoursDialog";
import type { TransitionHoursValues } from "@/lib/settings/jiraHoursRules";
import { usePlannerStore } from "@/store/usePlannerStore";
import {
  DEFAULT_TASK_STATUS,
  isDiscopedTaskStatus,
} from "@/lib/scheduler/taskStatus";


import {
  storyLabelForSync,
  type DiscoveredBoardStory,
} from "./helpers";
import {
  checkBeforePush,
  checkRemoteJiraChanges,
  searchMissingJiraStories,
} from "./jiraRequests";
import { runJiraPullForTasks, runJiraPushForTasks } from "./jiraSync";

import type { Dispatch, SetStateAction } from "react";
import type { JiraSyncPreparing } from "@/store/useJiraSyncStore";
import { showAlert, showConfirm } from "@/lib/ui/appDialog";
import type { BulkSyncLeftOutStory } from "@/lib/tracker/shared";
import type { BulkPasteRow } from "@/lib/planner/bulkTaskPaste";

/** Shown when the check before Push could not reach Jira: nothing is pushed. */
const PUSH_CHECK_FAILED: PushProblemView = {
  taskId: "",
  parentKey: "",
  issueKey: "",
  issueLabel: "",
  fromStatus: "",
  toStatus: "",
  available: [],
  reason: "Could not check with Jira, so nothing was pushed. Try again in a moment.",
  storyName: "",
};

/** What useJiraPushPull reads from the task table. */
export type JiraPushPullContext = {
  runAfterBulkMenuClose: (action: () => void | Promise<void>) => void;
  activeSquadId: string | null;
  getTaskForJiraSync: (taskId: string) => Task | null;
  setJiraSyncPreparing: (preparing: JiraSyncPreparing | null) => void;
  askPushConflict: (eligibleCount: number, changed: JiraPushConflictStory[], leftOut: BulkSyncLeftOutStory[], statusJump: string | null) => Promise<JiraPushConflictChoice>;
  resources: Resource[];
  askPushConfirm: (message: string, statusJump: string | null) => Promise<boolean>;
  askTransitionHours: (stories: TransitionHoursStoryView[], problems: PushProblemView[]) => Promise<TransitionHoursChoice>;
  orderedTasks: Task[];
  selectedTaskIdSet: Set<string>;
  visibleStatuses: string[];
  setVisibleStatuses: Dispatch<SetStateAction<string[]>>;
  addTasks: (drafts: BulkPasteRow[]) => string[];
  setFocusTaskId: Dispatch<SetStateAction<string | null>>;
  openBulkAssigneesForNewTasks: (newTaskIds: string[], reason: BulkAssigneesReason) => void;
};

/** Push to Jira and Pull from Jira for the dashboard: eligibility, conflict and confirm prompts, and importing stories found in Jira. Rebuilt on every render, like the inline handlers it replaced (no hooks inside). */
export const useJiraPushPull = (ctx: JiraPushPullContext) => {
  const {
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
  } = ctx;


  /**
   * Push stories to Jira: remote-change check → confirm / conflict dialog → push → save → summary banner.
   * Shared by Actions → Push to Jira and the row "Needs push" badge.
   * @param taskIds - Stories to push (non-eligible ones are reported as left out).
   */
  const pushTasksToJira = (taskIds: string[]) => {
    runAfterBulkMenuClose(async () => {
      if (!activeSquadId) {
        await showAlert({ title: "No squad selected", message: "Select a squad before syncing to Jira." });
        return;
      }

      const selectedTasksForSync = taskIds
        .map((taskId) => getTaskForJiraSync(taskId))
        .filter((task): task is Task => task !== null);

      const eligibleTasks = selectedTasksForSync.filter(isTaskEligibleForJiraSync);
      const discopedTasks = selectedTasksForSync.filter((task) => isDiscopedTaskStatus(task.status));
      const leftOutStories = listBulkSyncLeftOutStories(selectedTasksForSync);

      if (selectedTasksForSync.length === 0) {
        await showAlert({ title: "Nothing to push", message: "Select one or more stories to push to Jira." });
        return;
      }
      if (eligibleTasks.length === 0) {
        await showAlert({
          title: "Nothing to push",
          message:
            discopedTasks.length > 0
              ? "Discoped stories are not synced to Jira."
              : "No selected stories with a Jira link.",
        });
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
          await runJiraPullForTasks(activeSquadId, tasksToPull, resources, {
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

      const hoursByTask = await askHoursJiraNeeds(activeSquadId, eligibleTasks);
      if (hoursByTask === null) return;
      await runJiraPushForTasks(
        activeSquadId,
        eligibleTasks,
        Math.max(0, selectedTasksForSync.length - eligibleTasks.length),
        hoursByTask,
      );
    });
  };

  /**
   * The check before Push: ask for the empty hours Jira needs (J-1) and stop the whole Push when anything would fail
   * (Jira offers no way to a status, a sub-task can't reach its final status, or the check itself failed). Only stories
   * whose status changes, or that reach a final status (their sub-tasks move with them), are checked.
   * @returns Typed hours by task id ({} when nothing is needed), or null when nothing may be pushed.
   */
  const askHoursJiraNeeds = async (squadId: string, tasks: Task[]): Promise<Record<string, TransitionHoursValues> | null> => {
    const toCheck = tasks.filter((task) => {
      const synced = task.jira?.syncedFields?.status?.trim().toLowerCase() ?? "";
      return synced !== task.status.trim().toLowerCase() || subtaskFinalCandidates(task.status) !== null;
    });
    if (toCheck.length === 0) return {};
    setJiraSyncPreparing({
      mode: "push",
      title: "Getting ready to push",
      detail: "Checking with Jira that every status change can go through…",
    });
    let result;
    try {
      result = await checkBeforePush(squadId, toCheck);
    } finally {
      setJiraSyncPreparing(null);
    }
    const taskById = new Map(toCheck.map((task) => [task.id, task]));
    const nameOf = (taskId: string) => {
      const task = taskById.get(taskId);
      return task ? storyLabelForSync(task) : "";
    };
    const problems: PushProblemView[] = result
      ? result.problems.map((problem) => ({ ...problem, storyName: nameOf(problem.taskId) }))
      : [PUSH_CHECK_FAILED];
    const stories = (result?.stories ?? []).flatMap((story) =>
      taskById.has(story.taskId) ? [{ ...story, storyName: nameOf(story.taskId) }] : [],
    );
    if (problems.length === 0 && stories.length === 0) return {};
    const choice = await askTransitionHours(stories, problems);
    return choice.action === "push" ? choice.valuesByTask : null;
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
        await showAlert({ title: "No squad selected", message: "Select a squad before syncing from Jira." });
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
          await showAlert({ title: "Could not search Jira", message: found.error });
          return;
        }
        discoverWarning = found.error;
      }

      if (eligibleTasks.length === 0 && missingStories.length === 0) {
        await showAlert({
          title: "Nothing to pull",
          message:
            discopedTasks.length > 0
              ? "Discoped stories are not synced from Jira."
              : discoverWarning ||
                (selectedTasksForSync.length > 0
                  ? "No selected stories with a Jira link to pull."
                  : "No matching Jira tickets are missing from the dashboard."),
        });
        return;
      }
      const [pullQuestion, ...pullDetails] = [
        formatBulkPullConfirmMessage(
          eligibleTasks.length,
          selectedTasksForSync.length,
          discopedTasks.length,
          missingStories.length,
        ),
        discoverWarning,
      ]
        .filter(Boolean)
        .join("\n\n")
        .split("\n\n");
      if (!(await showConfirm({ title: pullQuestion, message: pullDetails.join("\n\n"), confirmLabel: "Pull" }))) {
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

      await runJiraPullForTasks(activeSquadId, tasksToPull, resources, {
        skippedCount: Math.max(0, selectedTasksForSync.length - eligibleTasks.length),
        discoverWarning,
        headlinePrefix: importedLine,
        forceSave: missingStories.length > 0,
        addedTaskIds,
      });
      openBulkAssigneesForNewTasks(addedTaskIds, "jira");
    });
  };

  return {
    pushTasksToJira,
    bulkSyncToJira,
    importDiscoveredStories,
    bulkPullFromJira,
  };
};
