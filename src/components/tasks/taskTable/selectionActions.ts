/** Handlers for actions on the selected stories (dashboard Actions menu). */

import { partitionJiraSprintAdd, partitionJiraSprintClear, buildRevertToJiraPatch, formatRevertToJiraHint, type JiraPendingChange } from "@/lib/tracker/shared";
import { copySelectedStoriesToClipboard } from "@/lib/planner/copySelectedStories";
import {
  formatSubtaskAssigneesOutsideRole,
  subtaskAssigneesOutsideRole,
} from "@/lib/planner/resourceIdentity";
import {
  type Resource,
  type Task,
} from "@/lib/scheduler/types";
import type { JiraSprintChoice } from "@/components/tasks/JiraSprintChoiceModal";


import {
  clampHours,
} from "./helpers";

import type { Dispatch, RefObject, SetStateAction } from "react";
import type { JiraSyncPreparing } from "@/store/useJiraSyncStore";
import { showConfirm, showPrompt } from "@/lib/ui/appDialog";

/** What useSelectionActions reads from the task table. */
export type SelectionActionsContext = {
  closeBulkStoryMenu: () => void;
  orderedTasks: Task[];
  selectedTaskIdSet: Set<string>;
  setExpandedJiraTaskIds: Dispatch<SetStateAction<string[]>>;
  visibleSelectedCount: number;
  expandedJiraTaskIdSet: Set<string>;
  updateTasks: (ids: string[], patch: Partial<Task>) => void;
  activeSquadId: string | null;
  setJiraSyncPreparing: (preparing: JiraSyncPreparing | null) => void;
  setActionFeedback: Dispatch<SetStateAction<string | null>>;
  setJiraSprintChoices: Dispatch<SetStateAction<JiraSprintChoice[] | null>>;
  isEditor: boolean;
  selectedTasks: Task[];
  pendingJiraSprintAddTasks: RefObject<{ id: string; storyName: string; storyLink: string; jiraSprintState: string | null; }[]>;
  canManageSprintLifecycle: boolean;
  runAfterBulkMenuClose: (action: () => void | Promise<void>) => void;
  setTagInputDraft: Dispatch<SetStateAction<string>>;
  setTaskTagModalId: Dispatch<SetStateAction<string | null>>;
  updateTask: (id: string, patch: Partial<Task>) => void;
  setGroupStoriesIds: Dispatch<SetStateAction<string[] | null>>;
  setBulkStatusIds: Dispatch<SetStateAction<string[] | null>>;
  setTodoModalDraft: Dispatch<SetStateAction<string>>;
  setTaskTodoModalId: Dispatch<SetStateAction<string | null>>;
  jiraSyncInProgress: boolean;
  resources: Resource[];
  setTaskPendingDelete: Dispatch<SetStateAction<string | null>>;
  removeTask: (id: string) => void;
  setSelectedTaskIds: Dispatch<SetStateAction<string[]>>;
};

/** Actions on the selected stories (Actions menu): Jira sprint add/clear, tags, to-dos, buffer hours, copy links, group, status, revert to Jira, remove. Rebuilt on every render, like the inline handlers it replaced (no hooks inside). */
export const useSelectionActions = (ctx: SelectionActionsContext) => {
  const {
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
  } = ctx;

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
      const response = await fetch("/api/tracker/sprint/stories", {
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

  const addSelectedJiraSprints = async () => {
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
      !(await showConfirm({
        title: `Add ${eligible.length} ${noun} to a Jira sprint?`,
        message: "This updates the ticket in Jira.",
        confirmLabel: "Add to sprint",
      }))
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

  const clearSelectedJiraSprints = async () => {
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
      !(await showConfirm({
        title: `Remove ${eligible.length} ${noun} from the Jira sprint?`,
        message: "They stay on this board with no Jira sprint.",
        confirmLabel: "Remove from sprint",
        tone: "danger",
      }))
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
        const response = await fetch("/api/tracker/backlog/stories", {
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
    runAfterBulkMenuClose(async () => {
      const ids = selectedTasks.map((task) => task.id);
      if (ids.length === 0) {
        return;
      }
      const raw = await showPrompt({
        title: `Set buffer hours for ${ids.length} selected ${ids.length === 1 ? "story" : "stories"}`,
        defaultValue: "0",
        inputType: "number",
      });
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
    runAfterBulkMenuClose(async () => {
      if (selectedTasks.length === 0) {
        return;
      }
      if (selectedTasks.length === 1) {
        setTagInputDraft("");
        setTaskTagModalId(selectedTasks[0].id);
        return;
      }
      const raw = await showPrompt({
        title: `Add a tag to ${selectedTasks.length} selected stories`,
        placeholder: "Tag",
        confirmLabel: "Add tag",
      });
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
    runAfterBulkMenuClose(async () => {
      if (selectedTasks.length === 0) {
        return;
      }
      if (selectedTasks.length === 1) {
        setTodoModalDraft(selectedTasks[0].taskNotes ?? "");
        setTaskTodoModalId(selectedTasks[0].id);
        return;
      }
      const raw = await showPrompt({
        title: `Add todo line(s) to ${selectedTasks.length} selected stories`,
        message: "One line per todo. Ctrl+Enter saves.",
        multiline: true,
        confirmLabel: "Add todo",
      });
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
  const revertTaskToJira = async (task: Task, changes: JiraPendingChange[]) => {
    if (jiraSyncInProgress) return;
    const storyLabel = task.storyName.trim() || task.storyLink.trim() || "this story";
    const skippedLines = formatSubtaskAssigneesOutsideRole(subtaskAssigneesOutsideRole(task, resources));
    const skippedNote = skippedLines.length > 0 ? `\n\n⚠ Not put back:\n${skippedLines.map((line) => `• ${line}`).join("\n")}` : "";
    const confirmed = await showConfirm({
      title: `Put back the Jira values on "${storyLabel}"?`,
      message: `${formatRevertToJiraHint(changes)}${skippedNote}`,
      confirmLabel: "Put back Jira values",
    });
    if (!confirmed) return;
    updateTask(task.id, buildRevertToJiraPatch(task));
    setActionFeedback(
      [
        `Reverted ${changes.length} ${changes.length === 1 ? "field" : "fields"} on "${storyLabel}" to the Jira values.`,
        ...skippedLines.map((line) => `⚠ ${line}.`),
      ].join(" "),
    );
  };

  const removeSelectedTasks = () => {
    runAfterBulkMenuClose(async () => {
      if (selectedTasks.length === 0) {
        return;
      }
      if (selectedTasks.length === 1) {
        setTaskPendingDelete(selectedTasks[0].id);
        return;
      }
      if (
        !(await showConfirm({
          title: `Remove ${selectedTasks.length} selected stories from the planner?`,
          message: "This cannot be undone.",
          confirmLabel: "Remove stories",
          tone: "danger",
        }))
      ) {
        return;
      }
      selectedTasks.forEach((task) => removeTask(task.id));
      setSelectedTaskIds([]);
      setActionFeedback(`${selectedTasks.length} stories removed.`);
    });
  };


  return {
    expandJiraForSelected,
    hideJiraForSelected,
    applyAddedJiraSprints,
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
    selectedJiraUpdatesVisible,
    removeSelectedTasks,
  };
};
