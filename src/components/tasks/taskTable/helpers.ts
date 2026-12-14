/** Small helpers, constants and types used by the dashboard task table. */
import { format } from "date-fns";
import { parseJiraIssueKey, type JiraPendingChange, type PullSuggestStory } from "@/lib/tracker/shared";
import type { PlannerSaveResult } from "@/lib/planner/flushPlannerState";
import { safeStoryHref } from "@/lib/ui/safeStoryHref";
import { effectiveMobileHours } from "@/lib/scheduler/mobilePlatform";
import { matchResourceByAssigneeLabel, resourceDisplayName } from "@/lib/planner/resourceIdentity";
import type { Resource, Task, TaskReplanStep } from "@/lib/scheduler/types";
import { taskStatuses } from "@/store/usePlannerStore";
import { defaultVisibleStatusFilter, isExcludedFromSchedule } from "@/lib/scheduler/taskStatus";

export const fmt = (date: Date | null) => (date ? format(date, "EEE dd MMM, hh:mm a") : "-");
export const fmtDateOnly = (date: Date) => format(date, "EEE dd MMM");
export const fmtTimeOnly = (date: Date) => format(date, "hh:mm a");

export const toggleName = (items: string[], value: string) =>
  items.includes(value) ? items.filter((item) => item !== value) : [...items, value];
export const clampHours = (value: number) => Math.max(0, Math.min(80, Number.isFinite(value) ? value : 0));
export const assigneeLabel = (name: string, resources: Resource[]) => {
  const matched = matchResourceByAssigneeLabel(name, resources);
  return matched ? resourceDisplayName(matched) : name;
};
export const openAssigneeInsight = (
  name: string,
  resources: Resource[],
  setInsightResourceName: (value: string | null) => void,
) => {
  const matched = matchResourceByAssigneeLabel(name, resources);
  setInsightResourceName(matched?.name ?? name);
};
export const totalEffortHours = (task: Task) =>
  task.beHours +
  task.feHours +
  effectiveMobileHours(task) +
  task.integrationHours +
  task.qcHours +
  (task.bufferHours ?? 0);

export const canCalculateRelease = (task: Task) =>
  !isExcludedFromSchedule(task.status) &&
  (task.feHours > 0 ||
    task.beHours > 0 ||
    effectiveMobileHours(task) > 0 ||
    task.integrationHours > 0 ||
    task.qcHours > 0 ||
    (task.bufferHours ?? 0) > 0);

export const defaultVisibleStatuses = defaultVisibleStatusFilter(taskStatuses);
export const developmentHours = (task: Task) =>
  task.beHours + task.feHours + effectiveMobileHours(task) + task.integrationHours;
export const replanStepOptions: { value: Exclude<TaskReplanStep, "Buffer">; label: string; hint: string }[] = [
  { value: "Start", label: "Start", hint: "Replan from the beginning." },
  { value: "FE", label: "FE", hint: "Treat BE as completed." },
  { value: "Integration", label: "Integration", hint: "Treat FE and BE as completed." },
  { value: "QC", label: "QC", hint: "Treat FE, BE, and Integration as completed." },
];

export const replanStepSelectValue = (step: TaskReplanStep | null | undefined): Exclude<TaskReplanStep, "Buffer"> => {
  if (step === "FE" || step === "Integration" || step === "QC") {
    return step;
  }
  if (step === "Buffer") {
    return "QC";
  }
  return "Start";
};

export const storyHref = safeStoryHref;

export const storyDisplayName = (task: Pick<Task, "id" | "storyName" | "storyLink">) => {
  const name = (task.storyName ?? "").trim();
  if (name) return name;
  const issueKey = parseJiraIssueKey(task.storyLink);
  if (issueKey) return issueKey;
  const link = task.storyLink.trim();
  if (link) return link;
  return "Untitled story";
};

/** Name shown for a story in Jira sync progress and summaries: name, else link, else id. */
export const storyLabelForSync = (task: Task) => task.storyName.trim() || task.storyLink.trim() || task.id;

export const RELEASE_GROUP_HELP =
  "Release group: stories with the same name share UAT and production release dates (case-sensitive). Use for bundles that must ship together.";

export const splitTodoLines = (raw: string | undefined) =>
  (raw ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
export const formatTagLabel = (tag: string) => tag.trim().split(/\s+/).join(" - ");

/** Latest of last pull / last push as "dd MMM HH:mm", or null when the story never synced. */
export const lastJiraSyncLabel = (task: Task): string | null => {
  const times = [task.jira?.lastPushedAt, task.jira?.lastPulledAt]
    .map((value) => (value ? Date.parse(value) : Number.NaN))
    .filter(Number.isFinite);
  return times.length > 0 ? format(new Date(Math.max(...times)), "dd MMM HH:mm") : null;
};

/** Stable key of a story's pending changes (detects edits made during this session). */
export const pendingChangesSignature = (changes: JiraPendingChange[] | undefined): string =>
  (changes ?? []).map((change) => `${change.field}:${change.to}`).join("|");

export const toolbarTriggerClass = (active: boolean, extraClass = "") =>
  ["toolbar-strip-btn", "inline-flex", "items-center", "gap-1.5", active ? "toolbar-strip-btn-active" : "", extraClass]
    .filter(Boolean)
    .join(" ");

/**
 * Hover text for an assignee picker trigger: who is assigned, or what to pick when empty.
 * @param roleLabel - Plural role name shown in the hint, e.g. "backend developers".
 * @param names - Currently assigned names.
 */
export const assigneePickerHint = (roleLabel: string, names: readonly string[] | null | undefined): string =>
  names && names.length > 0 ? `Assigned: ${names.join(", ")} — click to change` : `Choose ${roleLabel}`;

export type AssigneePickerKind = "be" | "fe" | "android" | "ios" | "int" | "qc" | "pm" | "status";

export type AssigneePickerOpen = {
  taskId: string;
  kind: AssigneePickerKind;
  trigger: HTMLElement;
} | null;

/** Stories pulled/pushed at the same time — small enough to stay under Jira rate limits. */
export const JIRA_SYNC_CONCURRENCY = 3;

/** Pull one story at a time so the database pool is not opened by several stories at once. */
export const JIRA_PULL_CONCURRENCY = 1;

/**
 * Banner line when saving after a Jira pull/push did not go through.
 * @param result - Save outcome (conflict = another save won even after merging).
 * @param subject - What is on screen but unsaved ("pull results" / "changes").
 */
export const jiraSyncSaveFailureMessage = (result: PlannerSaveResult, subject: string): string =>
  result === "conflict"
    ? `Planner save failed — someone else saved this planner at the same time; ${subject} are on screen but not saved. Click Reload in the sidebar, then run the Jira action again`
    : `Planner save failed — ${subject} are on screen but not saved; wait before refreshing`;

/** Backend → PM/Buffer estimation columns shown when Details is expanded (widths as % of the table). */
export const DETAILS_ESTIMATE_COLUMNS = [
  { key: "be", widthPercent: 7 },
  { key: "fe", widthPercent: 7 },
  { key: "mobile", widthPercent: 15 },
  { key: "integration", widthPercent: 8 },
  { key: "qc", widthPercent: 7 },
  { key: "pm-buffer", widthPercent: 8 },
] as const;

export const DETAILS_ESTIMATE_GRID_TEMPLATE = DETAILS_ESTIMATE_COLUMNS.map((column) => `${column.widthPercent}fr`).join(" ");
export const DETAILS_ESTIMATE_TOTAL_PERCENT = DETAILS_ESTIMATE_COLUMNS.reduce((sum, column) => sum + column.widthPercent, 0);
export const JIRA_RETRY_DELAY_MS = 1500;
export const COMMENTS_PREFETCH_DELAY_MS = 200;
/** Wait after the last story-link change before asking Jira for PM flags. */
export const PM_REFRESH_DEBOUNCE_MS = 800;

export type BulkStorySubmenu = "sprint" | "board";

export type DiscoveredBoardStory = {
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

export type PullSuggestModel = {
  changed: PullSuggestStory[];
  newStories: { key: string; summary: string }[];
};
