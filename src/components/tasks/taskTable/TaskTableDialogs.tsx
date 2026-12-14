"use client";

/** Task table dialogs and popovers, rendered by TaskTable. */

/** Dashboard task table: the sprint's stories, their hours, people and Jira actions. */
import { Fragment } from "react";
import { createPortal } from "react-dom";
import { isTaskEligibleForJiraSync } from "@/lib/tracker/shared";
import {
  STORY_LINK_HINT,
} from "@/lib/planner/jiraTaskFlowCopy";
import {
  type Resource,
  type Task,
} from "@/lib/scheduler/types";
import type { BulkAssigneesReason } from "@/components/tasks/BulkAssigneesModal";
import type { JiraSprintChoice } from "@/components/tasks/JiraSprintChoiceModal";
import dynamic from "next/dynamic";


import {
  storyLabelForSync,
} from "./helpers";
import { DeleteStoryDialog, StoryTagsDialog, StoryTimelineDialog, StoryTodoDialog } from "./storyDialogs";

/** Main sprint table on the dashboard. */
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { ScheduledTask } from "@/lib/scheduler/types";
import type { NoReleaseDateLabel } from "@/lib/scheduler/taskStatus";
import type { StoryPhase } from "@/lib/scheduler/currentPhase";
import type { OpenJiraSprint } from "@/lib/tracker/shared";
import type { BulkPasteRow } from "@/lib/planner/bulkTaskPaste";
import type { NudeReleaseGroupColor } from "@/lib/planner/releaseGroupColors";

const ResourceInsightModal = dynamic(() => import("@/components/resources/ResourceInsightModal").then((mod) => mod.ResourceInsightModal));
const BulkAddTasksModal = dynamic(() => import("@/components/tasks/BulkAddTasksModal").then((mod) => mod.BulkAddTasksModal));
const AddTaskModal = dynamic(() => import("@/components/tasks/AddTaskModal").then((mod) => mod.AddTaskModal));
const BulkAssigneesModal = dynamic(() => import("@/components/tasks/BulkAssigneesModal").then((mod) => mod.BulkAssigneesModal));
const GroupStoriesModal = dynamic(() => import("@/components/tasks/GroupStoriesModal").then((mod) => mod.GroupStoriesModal));
const BulkStatusModal = dynamic(() => import("@/components/tasks/BulkStatusModal").then((mod) => mod.BulkStatusModal));
const JiraSprintChoiceModal = dynamic(() => import("@/components/tasks/JiraSprintChoiceModal").then((mod) => mod.JiraSprintChoiceModal));
const StoryCommentsModal = dynamic(() => import("@/components/tasks/StoryCommentsModal").then((mod) => mod.StoryCommentsModal));
const MobileStartDateModal = dynamic(() => import("@/components/tasks/MobileStartDateModal").then((mod) => mod.MobileStartDateModal));

/** What TaskTableDialogs reads from the task table. */
export type TaskTableDialogsContext = {
  selectedTimelineTask: Task | null;
  selectedTimelineComputed: ScheduledTask | null;
  selectedTimelineNoReleaseLabel: NoReleaseDateLabel | null;
  pendingMarkProgressIds: Set<string>;
  isEditor: boolean;
  modalCurrentPhase: StoryPhase;
  updateTask: (id: string, patch: Partial<Task>) => void;
  setSelectedTimelineTaskId: Dispatch<SetStateAction<string | null>>;
  moStartDateModalTask: Task | null;
  setMoStartDateModalId: Dispatch<SetStateAction<string | null>>;
  tagModalTask: Task | null;
  tagInputDraft: string;
  setTagInputDraft: Dispatch<SetStateAction<string>>;
  setTaskTagModalId: Dispatch<SetStateAction<string | null>>;
  todoModalTask: Task | null;
  todoModalDraft: string;
  setTodoModalDraft: Dispatch<SetStateAction<string>>;
  setTaskTodoModalId: Dispatch<SetStateAction<string | null>>;
  taskPendingDelete: string | null;
  tasks: Task[];
  setTaskPendingDelete: Dispatch<SetStateAction<string | null>>;
  removeTask: (id: string) => void;
  taskTagModalId: string | null;
  taskTodoModalId: string | null;
  moStartDateModalId: string | null;
  isAddTaskOpen: boolean;
  boardOpenSprints: OpenJiraSprint[];
  setIsAddTaskOpen: Dispatch<SetStateAction<boolean>>;
  confirmAddTask: (choice: { issueType: string; sprint: { jiraSprintId: number; jiraSprintName: string; } | null; }) => void;
  isBulkAddOpen: boolean;
  assignableResources: Resource[];
  setIsBulkAddOpen: Dispatch<SetStateAction<boolean>>;
  addTasks: (drafts: BulkPasteRow[]) => string[];
  setFocusTaskId: Dispatch<SetStateAction<string | null>>;
  openBulkAssigneesForNewTasks: (newTaskIds: string[], reason: BulkAssigneesReason) => void;
  groupStoriesTasks: Task[];
  groupStoriesCurrentGroups: { name: string; count: number; }[];
  boardReleaseGroups: string[];
  releaseGroupColorMap: Map<string, NudeReleaseGroupColor>;
  setGroupStoriesIds: Dispatch<SetStateAction<string[] | null>>;
  updateTasks: (ids: string[], patch: Partial<Task>) => void;
  setActionFeedback: Dispatch<SetStateAction<string | null>>;
  commentsTask: Task | null;
  commentsIssueKey: string | null;
  activeSquadId: string | null;
  closeComments: () => void;
  jiraSprintChoices: JiraSprintChoice[] | null;
  setJiraSprintChoices: Dispatch<SetStateAction<JiraSprintChoice[] | null>>;
  pendingJiraSprintAddTasks: RefObject<{ id: string; storyName: string; storyLink: string; jiraSprintState: string | null; }[]>;
  postAddJiraSprints: (tasks: { id: string; storyName: string; storyLink: string; jiraSprintState: string | null; }[], sprintIdByProject?: Record<string, number> | undefined) => Promise<void>;
  bulkStatusTasks: Task[];
  bulkStatusCurrent: { status: string; count: number; }[];
  statusNames: string[];
  setBulkStatusIds: Dispatch<SetStateAction<string[] | null>>;
  revealStatusInFilter: (status: string) => void;
  bulkAssignees: { taskIds: string[]; reason: BulkAssigneesReason; openedAt: number; } | null;
  bulkAssigneesTasks: Task[];
  resources: Resource[];
  canManageSprintLifecycle: boolean;
  setBulkAssignees: Dispatch<SetStateAction<{ taskIds: string[]; reason: BulkAssigneesReason; openedAt: number; } | null>>;
  applyTaskPatches: (patches: { id: string; patch: Partial<Task>; }[]) => void;
  storyFieldsOpen: { taskId: string; trigger: HTMLElement; } | null;
  storyFieldsTask: Task | null | undefined;
  storyFieldsMenuRef: RefObject<HTMLFormElement | null>;
  storyFieldsMenuPos: { top: number; left: number; width: number; };
  commitOpenStoryFields: (close: boolean) => void;
  storyFieldsDraft: { storyName: string; storyLink: string; };
  setStoryFieldsDraft: Dispatch<SetStateAction<{ storyName: string; storyLink: string; }>>;
  linkInputsRef: RefObject<Record<string, HTMLInputElement | null>>;
  setStoryFieldsOpen: Dispatch<SetStateAction<{ taskId: string; trigger: HTMLElement; } | null>>;
  insightResourceName: string | null;
  setInsightResourceName: Dispatch<SetStateAction<string | null>>;
};

/** The task table's dialogs and popovers: timeline, tags, to-dos, delete, add, bulk edits, comments, Jira sprint choice and story fields. */
export function TaskTableDialogs({ ctx }: { ctx: TaskTableDialogsContext }) {
  const {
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
  } = ctx;
  return (
    <>
  {selectedTimelineTask && selectedTimelineComputed && (
    <StoryTimelineDialog
      task={selectedTimelineTask}
      computed={selectedTimelineComputed}
      noReleaseLabel={selectedTimelineNoReleaseLabel}
      needsRemark={pendingMarkProgressIds.has(selectedTimelineTask.id)}
      isEditor={isEditor}
      currentPhase={modalCurrentPhase}
      onReplanStepChange={(replanFromStep) => updateTask(selectedTimelineTask.id, { replanFromStep })}
      onClose={() => setSelectedTimelineTaskId(null)}
    />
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
    <StoryTagsDialog
      task={tagModalTask}
      draft={tagInputDraft}
      onDraftChange={setTagInputDraft}
      onPatch={(patch) => updateTask(tagModalTask.id, patch)}
      onClose={() => {
        setTaskTagModalId(null);
        setTagInputDraft("");
      }}
    />
  ) : null}
  {todoModalTask ? (
    <StoryTodoDialog
      task={todoModalTask}
      draft={todoModalDraft}
      isEditor={isEditor}
      onDraftChange={setTodoModalDraft}
      onSave={() => {
        updateTask(todoModalTask.id, { taskNotes: todoModalDraft });
        setTaskTodoModalId(null);
      }}
      onClose={() => setTaskTodoModalId(null)}
    />
  ) : null}
  {taskPendingDelete ? (
    <DeleteStoryDialog
      label={(() => {
        const t = tasks.find((item) => item.id === taskPendingDelete);
        return t ? (t.storyName ?? "").trim() || t.storyLink.trim() || t.id : "This task";
      })()}
      onCancel={() => setTaskPendingDelete(null)}
      onConfirm={() => {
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
    />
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
      resources={assignableResources}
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
      statuses={statusNames}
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
    </>
  );
}
