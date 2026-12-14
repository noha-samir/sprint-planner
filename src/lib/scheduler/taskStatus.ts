import type { TaskWorkflowStatus } from "./types";

/** Planner-only status — never synced to Jira. */
export const DISCOPED_STATUS: TaskWorkflowStatus = "Discoped";

/**
 * Planner story statuses, plus planner-only Discoped.
 */
export const DEFAULT_JIRA_STORY_STATUSES: TaskWorkflowStatus[] = [
  DISCOPED_STATUS,
  "To Do",
  "In Progress",
  "Blocked",
  "Ready for Review",
  "Initial Review",
  "Final Review",
  "Ready for Testing",
  "Testing",
  "Pending Bug Fixes",
  "UAT",
  "STAGING",
  "Ready for Production",
  "Production",
  "Closed",
  "Cancelled",
];

const OLD_PLANNER_TO_JIRA: Record<string, TaskWorkflowStatus> = {
  TODO: "To Do",
  InProgress: "In Progress",
  Testing: "Testing",
  UAT: "UAT",
  Released: "Production",
};

const normalize = (value: string) => value.trim().toLowerCase();

/**
 * One configured story status (board settings). Its name must match the Jira workflow; `behavesLike` is the
 * built-in status whose rules it follows (phase, release dates, Jira steps).
 */
export type StoryStatusDefinition = {
  name: string;
  behavesLike: string;
  /** Unticked in the dashboard status filter by default. */
  hiddenByDefault: boolean;
  /** The scheduler gives stories in this status no work and no dates. */
  excludedFromSchedule: boolean;
};

/** Statuses the planner has rules for; a configured status behaves like one of these. */
export const BUILT_IN_STORY_STATUSES: TaskWorkflowStatus[] = [];

/** Built-in statuses that keep their name: new stories start in To Do, and Discoped never goes to Jira. */
export const FIXED_STORY_STATUSES: TaskWorkflowStatus[] = ["Discoped", "To Do"];

let catalog: StoryStatusDefinition[] | null = null;
let catalogByName = new Map<string, StoryStatusDefinition>();

/** Built-in status a status name follows: its configured `behavesLike`, or the name itself. */
export const behavesLikeStatus = (status: string): string => catalogByName.get(normalize(status))?.behavesLike ?? status;

const statusKey = (status: string) => normalize(behavesLikeStatus(status));

/**
 * The configured name for a built-in status (the first status that behaves like it), or the built-in name.
 * Used where the planner writes a status itself, e.g. a parent status derived from Jira subtasks.
 */
export const statusNameFor = (builtIn: string): string =>
  catalog?.find((item) => normalize(item.behavesLike) === normalize(builtIn))?.name ?? builtIn;

/** Map legacy planner statuses and unknown values onto a Jira / planner status name. */
export const normalizeTaskStatus = (raw: string | null | undefined): TaskWorkflowStatus => {
  const trimmed = raw?.trim() || "";
  if (!trimmed) {
    return "To Do";
  }
  if (normalize(trimmed) === "discoped") {
    return DISCOPED_STATUS;
  }
  if (OLD_PLANNER_TO_JIRA[trimmed]) {
    return OLD_PLANNER_TO_JIRA[trimmed];
  }
  const exact = storyStatusNames().find((status) => normalize(status) === normalize(trimmed));
  return exact ?? trimmed;
};

export const DEFAULT_TASK_STATUS: TaskWorkflowStatus = "To Do";

BUILT_IN_STORY_STATUSES.push(...DEFAULT_JIRA_STORY_STATUSES, "Backlog", "Ready for Development");

/** The default list: every planner status, following its own rules. */
export const defaultStoryStatusCatalog = (): StoryStatusDefinition[] =>
  DEFAULT_JIRA_STORY_STATUSES.map((name) => ({
    name,
    behavesLike: name,
    hiddenByDefault: builtInHiddenByDefault(name),
    excludedFromSchedule: builtInExcludedFromSchedule(name),
  }));

/**
 * Use a saved status list (board settings) for every rule in this module; null goes back to the defaults.
 * The browser calls it when the board settings load; the server before Jira work.
 */
export const setStoryStatusCatalog = (list: readonly StoryStatusDefinition[] | null): void => {
  catalog = list && list.length > 0 ? list.map((item) => ({ ...item })) : null;
  catalogByName = new Map((catalog ?? []).map((item) => [normalize(item.name), item]));
};

/** Status names in board order: the saved list, or the default list. */
export const storyStatusNames = (): TaskWorkflowStatus[] =>
  catalog ? catalog.map((item) => item.name) : [...DEFAULT_JIRA_STORY_STATUSES];

/** Discoped (planner-only status). */
export const isDiscopedTaskStatus = (status: string): boolean => statusKey(status) === "discoped";

/** Discoped / Cancelled / Closed — out of active planning. */
export const isInactiveTaskStatus = (status: string): boolean => {
  const value = statusKey(status);
  return value === "cancelled" || value === "closed" || value === "discoped";
};

/** Production / done shipping states (was Released). Ready for Production and STAGING stay schedulable (buffer phase). */
export const isReleasedTaskStatus = (status: string): boolean => {
  const value = statusKey(status);
  return value === "production" || value === "done" || value === "released";
};

/** Ready for Production / STAGING — past QC, schedule from buffer. */
export const isBufferPhaseTaskStatus = (status: string): boolean => {
  const value = statusKey(status);
  return value === "ready for production" || value === "staging";
};

/** UAT. */
export const isUatTaskStatus = (status: string): boolean => statusKey(status) === "uat";

/** Blocked. */
export const isBlockedTaskStatus = (status: string): boolean => statusKey(status) === "blocked";

/** UAT / STAGING — go-live dates pending on the PM. */
export const isReleasePendingOnPmStatus = (status: string): boolean => {
  const value = statusKey(status);
  return value === "uat" || value === "staging";
};

/** Ready for Production — go-live dates pending on the EM. */
export const isReleasePendingOnEmStatus = (status: string): boolean =>
  statusKey(status) === "ready for production";

/** Scheduler no longer owns UAT/Production dates (PM or EM handoff). */
export const isReleaseDateHandoffStatus = (status: string): boolean =>
  isReleasePendingOnPmStatus(status) || isReleasePendingOnEmStatus(status);

const isReadyForDevelopmentStatus = (status: string): boolean => statusKey(status) === "ready for development";

/** Blocked / Ready for Development — work is not moving, so no UAT/Production dates are promised. */
export const isReleaseDateOnHoldStatus = (status: string): boolean =>
  isBlockedTaskStatus(status) || isReadyForDevelopmentStatus(status);

/**
 * Whether the scheduler leaves UAT/Production dates empty for this status: go-live handed to PM/EM, or work on hold.
 * The story's work hours are still scheduled.
 */
export const hasNoComputedReleaseDates = (status: string): boolean =>
  isReleaseDateHandoffStatus(status) || isReleaseDateOnHoldStatus(status);

export type NoReleaseDateLabel = "Pending on PM" | "Pending on EM" | "On hold" | "Awaiting dev";

/** UI label shown instead of UAT/Production dates, or null when the scheduler computes them. */
export const noReleaseDateLabel = (status: string): NoReleaseDateLabel | null => {
  if (isReleasePendingOnEmStatus(status)) {
    return "Pending on EM";
  }
  if (isReleasePendingOnPmStatus(status)) {
    return "Pending on PM";
  }
  if (isBlockedTaskStatus(status)) {
    return "On hold";
  }
  if (isReadyForDevelopmentStatus(status)) {
    return "Awaiting dev";
  }
  return null;
};

/** Ready for Testing / Testing / Pending Bug Fixes — the QC phase. */
export const isTestingTaskStatus = (status: string): boolean => {
  const value = statusKey(status);
  return value === "testing" || value === "ready for testing" || value === "pending bug fixes";
};

/** Testing — QC has already started on the story (Ready for Testing has not). */
export const isQcInProgressStatus = (status: string): boolean => statusKey(status) === "testing";

/** Still in the open / backlog-ish bucket (was TODO) — used for reorder. */
export const isTodoTaskStatus = (status: string): boolean => {
  const value = statusKey(status);
  return (
    value === "to do" ||
    value === "todo" ||
    value === "backlog" ||
    value === "ready for development" ||
    value === "problem discovery" ||
    value === "story writing" ||
    value === "ready for design" ||
    value === "in design" ||
    value === "initial design" ||
    value === "final design" ||
    value === "final review" ||
    value === "initial review"
  );
};

function builtInExcludedFromSchedule(status: string): boolean {
  return isInactiveTaskStatus(status) || isReleasedTaskStatus(status);
}

function builtInHiddenByDefault(status: string): boolean {
  if (isInactiveTaskStatus(status) || isReleasedTaskStatus(status)) {
    return true;
  }
  return statusKey(status) === "backlog";
}

/** Inactive or released (or set so in the board settings) — the scheduler gives these stories no dates. */
export const isExcludedFromSchedule = (status: string): boolean =>
  catalogByName.get(normalize(status))?.excludedFromSchedule ?? builtInExcludedFromSchedule(status);

/** Statuses hidden in the dashboard filter by default (board settings decide for configured statuses). */
export const isHiddenByDefaultStatusFilter = (status: string): boolean =>
  catalogByName.get(normalize(status))?.hiddenByDefault ?? builtInHiddenByDefault(status);

/**
 * Status filter options: known planner list first, then any extra statuses already on tasks.
 */
export const buildStatusFilterOptions = (
  knownStatuses: readonly string[],
  taskStatuses: Iterable<string | null | undefined>,
): string[] => {
  const seen = new Set<string>();
  const options: string[] = [];

  const push = (raw: string) => {
    const normalized = normalizeTaskStatus(raw);
    const label = normalized.trim();
    if (!label) return;
    const key = normalize(label);
    if (seen.has(key)) return;
    seen.add(key);
    const knownMatch = knownStatuses.find((status) => normalize(status) === key);
    options.push(knownMatch ?? label);
  };

  for (const status of knownStatuses) {
    push(status);
  }
  for (const status of taskStatuses) {
    if (typeof status === "string") {
      push(status);
    }
  }
  return options;
};

/** Default-on statuses for a filter option list (excludes discoped / done / closed / etc.). */
export const defaultVisibleStatusFilter = (options: readonly string[]): string[] =>
  options.filter((status) => !isHiddenByDefaultStatusFilter(status));

/**
 * Unique visual key per planner status — used for row/chip/filter colors.
 * Every default status maps to a distinct key (no shared palette buckets).
 */
export const TASK_STATUS_COLOR_KEYS = [
  "discoped",
  "todo",
  "in-progress",
  "blocked",
  "ready-for-review",
  "initial-review",
  "final-review",
  "ready-for-testing",
  "testing",
  "pending-bug-fixes",
  "uat",
  "staging",
  "ready-for-production",
  "production",
  "closed",
  "cancelled",
  "default",
] as const;

export type TaskStatusColorKey = (typeof TASK_STATUS_COLOR_KEYS)[number];

const STATUS_COLOR_BY_NAME: Record<string, TaskStatusColorKey> = {
  discoped: "discoped",
  "to do": "todo",
  todo: "todo",
  "in progress": "in-progress",
  inprogress: "in-progress",
  blocked: "blocked",
  "ready for review": "ready-for-review",
  "initial review": "initial-review",
  "final review": "final-review",
  "ready for testing": "ready-for-testing",
  testing: "testing",
  "pending bug fixes": "pending-bug-fixes",
  uat: "uat",
  staging: "staging",
  "ready for production": "ready-for-production",
  production: "production",
  released: "production",
  done: "production",
  closed: "closed",
  cancelled: "cancelled",
};

/** Resolve the unique color key for a status label. */
export const taskStatusColorKey = (status: string): TaskStatusColorKey =>
  STATUS_COLOR_BY_NAME[statusKey(status)] ?? "default";

/** CSS class for a table row in this status's color. */
export const statusRowClass = (status: string): string => `status-row-${taskStatusColorKey(status)}`;
/** CSS class for a status chip in this status's color. */
export const statusChipClass = (status: string): string => `status-chip-${taskStatusColorKey(status)}`;
/** CSS class for a status filter row in this status's color. */
export const statusFilterClass = (status: string): string =>
  `status-filter-row-${taskStatusColorKey(status)}`;

/**
 * Coarse buckets for resource insight task lists.
 * Order: To Do → In Progress → In Review → Done.
 * Display labels stay the exact Jira / planner status names.
 */
export type ResourceInsightStatusBucket = "todo" | "in-progress" | "in-review" | "done";

/** Resource insight bucket for a status. Any status with "review" in it counts as in review. */
export const resourceInsightStatusBucket = (status: string): ResourceInsightStatusBucket => {
  const value = statusKey(status);
  if (
    value === "done" ||
    value === "production" ||
    value === "released" ||
    value === "closed" ||
    value === "cancelled" ||
    value === "discoped"
  ) {
    return "done";
  }
  if (
    value === "ready for review" ||
    value === "initial review" ||
    value === "final review" ||
    value.includes("review")
  ) {
    return "in-review";
  }
  if (isTodoTaskStatus(status)) {
    return "todo";
  }
  return "in-progress";
};

const RESOURCE_INSIGHT_BUCKET_RANK: Record<ResourceInsightStatusBucket, number> = {
  todo: 0,
  "in-progress": 1,
  "in-review": 2,
  done: 3,
};

/** Sort key for resource insight: To Do → In Progress → In Review → Done. */
export const resourceInsightStatusRank = (status: string): number =>
  RESOURCE_INSIGHT_BUCKET_RANK[resourceInsightStatusBucket(status)];
