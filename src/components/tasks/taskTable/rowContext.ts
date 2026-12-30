/** What each dashboard table row reads from the table (state, lookups and handlers). */
import type { Dispatch, ReactNode, RefObject, SetStateAction } from "react";
import type { NudeReleaseGroupColor } from "@/lib/planner/releaseGroupColors";
import type { Config, Resource, ScheduledTask, Task } from "@/lib/scheduler/types";
import type { JiraPendingChange } from "@/lib/tracker/shared";
import type { AssigneePickerKind, AssigneePickerOpen } from "./helpers";
import type { StoryUpdatesState } from "./useStoryUpdates";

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
  /** Updates log of the squad and the EM's "No" answers to "Make story Blocked?". */
  storyUpdates: StoryUpdatesState;
  /** Story id → working days since its last update, for open stories past the warning. */
  staleUpdateDaysById: Map<string, number>;
  setUpdatesTaskId: Dispatch<SetStateAction<string | null>>;
  /** Opens the blocked sub-tasks dialog of a story (the "⛔ N sub-task(s) blocked" flag). */
  setBlockedTaskId: Dispatch<SetStateAction<string | null>>;
};
