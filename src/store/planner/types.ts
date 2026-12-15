/** Types of the main planner store: its state and actions, and the board snapshot the server returns. */
import type { BoardVersionChanges } from "@/lib/planner/boardVersionRule";
import type { SharedSprintSettings } from "@/lib/scheduler/sharedSprintSettings";
import type { ResourceUtilization, SprintTaskUtilization } from "@/lib/scheduler/utilization";
import type { PlannerMeta } from "@/lib/planner/plannerMeta";
import type { MarkProgressScope } from "@/lib/planner/markProgressScope";
import type { BulkPasteRow } from "@/lib/planner/bulkTaskPaste";
import type { CarryOverRemainingByTaskId } from "../taskRules";
import type { Config, Resource, ScheduleResult, Task } from "@/lib/scheduler/types";

export type ServerPlannerSnapshot = {
  tasks: Task[];
  resources: Resource[];
  config: Config;
  plannerMeta?: PlannerMeta;
  timelineStartDate?: string | null;
  serverUpdatedAt?: string | null;
};

/** Everything the planner store holds, plus its actions. */
export interface PlannerState {
  hasHydrated: boolean;
  activeSquadId: string | null;
  /** Squad the tasks and people on screen were loaded for. Null until a load lands. */
  boardSquadId: string | null;
  timelineStartDate: string | null;
  /** ISO time of last local edit; used to avoid server hydrate overwriting unsynced pulls. */
  lastLocalMutationAt: string | null;
  /** Last known server updatedAt for optimistic concurrency on save. */
  lastServerUpdatedAt: string | null;
  /**
   * Bumped on Start New Sprint so the dashboard can reset filters
   * (carry-overs become current-sprint rows).
   */
  sprintBoardGeneration: number;
  tasks: Task[];
  resources: Resource[];
  config: Config;
  plannerMeta: PlannerMeta;
  result: ScheduleResult;
  remainingUtilization: ResourceUtilization[];
  sprintUtilization: SprintTaskUtilization;
  addTask: (draft?: {
    issueType?: string;
    jiraSprintId?: number | null;
    jiraSprintName?: string | null;
    jiraSprintState?: "active" | "none" | null;
  }) => string;
  addTasks: (drafts: BulkPasteRow[]) => string[];
  updateTask: (id: string, patch: Partial<Task>) => void;
  /** Apply the same patch to many tasks in one reschedule / save. */
  updateTasks: (ids: string[], patch: Partial<Task>) => void;
  /**
   * Apply a different patch per task in one reschedule / save (e.g. all Jira pull/push results at once).
   * Same rules as updateTask (priority uniqueness, release compaction, Need remark).
   */
  applyTaskPatches: (patches: Array<{ id: string; patch: Partial<Task> }>) => void;
  removeTask: (id: string) => void;
  addResource: (type: Resource["type"]) => void;
  /** Append a Jira-validated roster person (exact display name). */
  addMappedResource: (resource: Resource) => void;
  /**
   * Add capacity rows the server already saved (people of this squad the board did not list yet).
   * Not a local edit: no unsaved flag and no remark flags.
   */
  mergeServerResources: (incoming: Resource[]) => void;
  updateResource: (index: number, resource: Resource) => void;
  removeResource: (index: number) => void;
  /** Rename resources to Jira display names and clear nicknames (after assignee sync). */
  applyJiraResourceRenames: (renames: Array<{ from: string; to: string }>) => void;
  clearResourceNicknames: () => void;
  /** Apply home-squad days off and story hours per day to the plan without marking the board unsaved. */
  applyPeopleSchedule: (patch: {
    personOffDays: Record<string, string[]>;
    personLentHours: Record<string, number>;
    borrowedPeople: string[];
    personStoryHours?: Record<string, Record<string, number>>;
  }) => void;
  updateConfig: (patch: Partial<Config>) => void;
  startNewSprint: (options?: {
    sprintStartDate?: string;
    /** When set, custom sprint end; when null/omitted with normal=true, clear custom end. */
    sprintEndDate?: string | null;
    normalSprint?: boolean;
    carryRemainingByTaskId?: CarryOverRemainingByTaskId;
    /** Shared hours, workday start, normal length and holidays the new sprint takes. */
    sharedSettings?: SharedSprintSettings;
  }) => Promise<void>;
  /** Replace the live board with an archived History snapshot (tasks / resources / config). */
  restoreSprintFromHistory: (snapshot: {
    tasks: Task[];
    resources: Resource[];
    config: Config;
    /** Shared hours, workday start, normal length and holidays the restored sprint runs on. */
    sharedSettings?: SharedSprintSettings;
  }) => void;
  hydrateFromServer: (data: ServerPlannerSnapshot, options?: { force?: boolean; squadId?: string }) => void;
  /** Open one squad's saved board and select that squad in the same update. */
  openSquadBoard: (squadId: string, data: ServerPlannerSnapshot | null) => void;
  /**
   * After a save conflict: take the saved planner and re-apply only our local versions of `keepLocalTaskIds`
   * (e.g. stories a Jira pull/push just changed). Stays dirty so the next save writes the merge.
   */
  rebaseOntoServerSnapshot: (data: ServerPlannerSnapshot, keepLocalTaskIds: string[]) => void;
  /** Drop unsaved local edits and load the saved planner as-is. */
  replaceWithServerSnapshot: (data: ServerPlannerSnapshot) => void;
  markProgressNow: (scope: MarkProgressScope) => void;
  /**
   * Record a successful save. Clears `lastLocalMutationAt` only when it still equals `savedMutationAt`
   * (the stamp captured when the save started); omit it to clear unconditionally.
   */
  markPlannerSyncedToServer: (serverUpdatedAt?: string | null, savedMutationAt?: string | null) => void;
  /**
   * Keep the new board version after this tab changed people on the server (borrow, add person).
   * Only moves forward when the tab had already seen the previous version, so other saves still 409.
   */
  adoptBoardVersions: (changes: BoardVersionChanges | null | undefined) => void;
  setHasHydrated: (value: boolean) => void;
  setActiveSquadId: (squadId: string | null) => void;
  setBoardSquadId: (squadId: string | null) => void;
  setTimelineStartDate: (timelineStartDate: string | null) => void;
  hydrateEmptySquad: () => void;
}
