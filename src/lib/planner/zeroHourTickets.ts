/**
 * Zero-hour tickets (Dashboard → Tasks): every story of the open squad, and every Jira sub-task, whose hours are
 * missing or 0, grouped by story. Finished, Blocked, Staging, UAT, Ready for Production and Production work is left out.
 */
import { buildJiraIssueBrowseUrl, parseJiraIssueKey } from "@/lib/tracker/shared";
import { effectiveIssueType } from "@/lib/planner/taskIssueFilters";
import {
  isBlockedTaskStatus,
  isBufferPhaseTaskStatus,
  isExcludedFromSchedule,
  isReleasedTaskStatus,
  isUatTaskStatus,
} from "@/lib/scheduler/taskStatus";
import type { Task } from "@/lib/scheduler/types";

export type ZeroHourReason = "zero" | "missing";

export type ZeroHourTicket = {
  taskId: string;
  issueKey: string;
  storyName: string;
  /** Clipboard label, e.g. "DEF-12 · Sub-task · Pricing" or "DEF-1 · Pricing". */
  label: string;
  link: string;
  copyable: boolean;
  kind: "parent" | "subtask";
  /** Issue type for a parent, "Sub-task" for a subtask. */
  typeLabel: string;
  reason: ZeroHourReason;
};

type HourState = "positive" | "zero" | "missing";

const WORK_WORD = /\b(design|testing|test|automation)\b/i;

const DESIGN_STATUSES = new Set([
  "design",
  "in design",
  "initial design",
  "final design",
  "ready for design",
  "design review",
  "problem discovery",
  "story writing",
]);

/**
 * Classify a planner hour value.
 * Missing, null, and non-finite values are empty. Zero and negative values are empty too.
 */
const hourState = (hours: number | null | undefined): HourState => {
  if (hours == null || typeof hours !== "number" || !Number.isFinite(hours)) {
    return "missing";
  }
  if (hours <= 0) {
    return "zero";
  }
  return "positive";
};

const finiteHours = (hours: number | null | undefined): number => {
  if (hours == null || typeof hours !== "number" || !Number.isFinite(hours)) {
    return 0;
  }
  return Math.max(0, hours);
};

/**
 * Development estimate Push writes: FE + BE + Android, plus iOS only when Needs iOS is on.
 * A missing part counts as 0 in the sum. The state is missing when the sum is empty and no part was stored as 0.
 */
const developmentEstimate = (task: Task): { sum: number; state: HourState } => {
  const parts: Array<number | null | undefined> = [task.feHours, task.beHours, task.androidHours];
  if (task.needsIos) {
    parts.push(task.iosHours);
  }
  const sum = parts.reduce((total: number, hours) => total + finiteHours(hours), 0);
  if (sum > 0) {
    return { sum, state: "positive" };
  }
  if (parts.some((hours) => hourState(hours) === "zero")) {
    return { sum, state: "zero" };
  }
  return { sum, state: "missing" };
};

/**
 * "0h" when a numeric zero was stored. "no hours" when the value was never set.
 */
const reasonFromStates = (states: HourState[]): ZeroHourReason =>
  states.includes("zero") ? "zero" : "missing";

const storyNameOf = (task: Task): string => {
  const trimmed = task.storyName?.trim() ?? "";
  return trimmed || "Untitled";
};

/**
 * Finished, Blocked, Staging, UAT, Ready for Production and Production work stays out of the list (stories and
 * sub-tasks alike): development is over by then.
 */
const isLeftOutStatus = (status: string): boolean =>
  isExcludedFromSchedule(status) ||
  isBlockedTaskStatus(status) ||
  isBufferPhaseTaskStatus(status) ||
  isUatTaskStatus(status) ||
  isReleasedTaskStatus(status);

/**
 * Finished, Blocked, Staging, UAT, Ready for Production and Production work, design statuses, and design, test, or automation tickets stay out of the list.
 * Title and issue type match those words as whole words. Latest is not a match for test.
 */
const isLeftOutTicket = (task: Task): boolean => {
  if (isLeftOutStatus(task.status ?? "")) {
    return true;
  }
  if (DESIGN_STATUSES.has((task.status ?? "").trim().toLowerCase())) {
    return true;
  }
  if (WORK_WORD.test(task.storyName ?? "")) {
    return true;
  }
  return WORK_WORD.test(task.issueType ?? "");
};

/** Stable identity so the same browse URL is listed once, ignoring key case. */
const linkIdentity = (link: string): string => {
  const trimmed = link.trim();
  if (!trimmed) {
    return "";
  }
  const key = parseJiraIssueKey(trimmed);
  try {
    const href = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(href);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return trimmed.toLowerCase();
    }
    if (key) {
      return `${url.origin.toLowerCase()}/browse/${key}`;
    }
    return url.toString().toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
};

const parentIssueKey = (task: Task): string => {
  const fromLink = parseJiraIssueKey(task.storyLink ?? "");
  if (fromLink) {
    return fromLink;
  }
  const fromMeta = task.jira?.parentIssueKey?.trim() ?? "";
  return parseJiraIssueKey(fromMeta) ?? "";
};

const dedupe = (rows: ZeroHourTicket[], seen: Set<string>): ZeroHourTicket[] => {
  const kept: ZeroHourTicket[] = [];
  for (const row of rows) {
    const identity = linkIdentity(row.link);
    if (identity) {
      if (seen.has(identity)) {
        continue;
      }
      seen.add(identity);
    }
    kept.push(row);
  }
  return kept;
};

/**
 * Open parents whose development or testing estimate is missing or zero, then subtasks whose own hours are.
 * Subtasks are listed first, in board order. Parents follow in board order.
 * Reads the tasks passed in. Sprint, type, and search filters are not applied.
 * Finished tickets are left out, and so are design, test, and automation tickets. A matching parent takes its subtasks with it.
 * @param tasks - Every planner task to scan, including rows parked for the next sprint.
 * @returns One row per ticket. Duplicate Jira links are dropped, keeping the subtask when both match. Rows with no link stay, marked not copyable.
 */
export const gatherZeroHourTickets = (tasks: readonly Task[]): ZeroHourTicket[] => {
  const subtaskRows: ZeroHourTicket[] = [];
  const parentRows: ZeroHourTicket[] = [];

  for (const task of tasks) {
    if (isLeftOutTicket(task)) {
      continue;
    }

    const name = storyNameOf(task);
    const storyLink = task.storyLink?.trim() ?? "";
    const development = developmentEstimate(task);
    const testing = hourState(task.qcHours);
    if (development.state !== "positive" || testing !== "positive") {
      const issueKey = parentIssueKey(task);
      const empty = [development.state, testing].filter((state) => state !== "positive");
      parentRows.push({
        taskId: task.id,
        issueKey,
        storyName: name,
        label: issueKey ? `${issueKey} · ${name}` : name,
        link: storyLink,
        copyable: storyLink.length > 0,
        kind: "parent",
        typeLabel: effectiveIssueType(task.issueType),
        reason: reasonFromStates(empty),
      });
    }

    for (const subtask of task.jira?.subtasks ?? []) {
      if (subtask.status && isLeftOutStatus(subtask.status)) {
        continue;
      }
      const issueKey = parseJiraIssueKey(subtask.key ?? "");
      if (!issueKey) {
        continue;
      }
      const own = hourState(subtask.hours);
      if (own === "positive") {
        continue;
      }
      const link = storyLink ? buildJiraIssueBrowseUrl(storyLink, issueKey) : "";
      subtaskRows.push({
        taskId: task.id,
        issueKey,
        storyName: name,
        label: `${issueKey} · Sub-task · ${name}`,
        link,
        copyable: link.length > 0,
        kind: "subtask",
        typeLabel: "Sub-task",
        reason: reasonFromStates([own]),
      });
    }
  }

  const seen = new Set<string>();
  return [...dedupe(subtaskRows, seen), ...dedupe(parentRows, seen)];
};

/** A story with its 0-hour sub-tasks: one group of the Zero-hour tickets list. */
export type ZeroHourStoryGroup = {
  taskId: string;
  issueKey: string;
  storyName: string;
  link: string;
  typeLabel: string;
  /** The story's own row when its development or testing estimate is missing or 0; null when both are set. */
  story: ZeroHourTicket | null;
  /** Its sub-tasks whose own hours are missing or 0, in Jira order. */
  subtasks: ZeroHourTicket[];
  /** Where Jira had the story at the last pull when that is not the open sprint; null in the open sprint or unread. */
  sprintNote: "closed sprint" | "future sprint" | "no sprint" | null;
};

const SPRINT_NOTES = { closed: "closed sprint", future: "future sprint", none: "no sprint" } as const;

/**
 * The Zero-hour tickets list grouped by story, in board order: each story once, with its 0-hour sub-tasks under it.
 * A story whose own hours are set is listed only for its sub-tasks. Same rules and duplicate handling as
 * gatherZeroHourTickets; stories in any sprint of the squad are included.
 * @param tasks - Every planner task of the open squad.
 */
export const groupZeroHourTicketsByStory = (tasks: readonly Task[]): ZeroHourStoryGroup[] => {
  const rowsByTask = new Map<string, ZeroHourTicket[]>();
  for (const row of gatherZeroHourTickets(tasks)) {
    rowsByTask.set(row.taskId, [...(rowsByTask.get(row.taskId) ?? []), row]);
  }
  return tasks.flatMap((task) => {
    const rows = rowsByTask.get(task.id);
    if (!rows) return [];
    const state = task.jiraSprintState;
    return [
      {
        taskId: task.id,
        issueKey: parentIssueKey(task),
        storyName: storyNameOf(task),
        link: task.storyLink?.trim() ?? "",
        typeLabel: effectiveIssueType(task.issueType),
        story: rows.find((row) => row.kind === "parent") ?? null,
        subtasks: rows.filter((row) => row.kind === "subtask"),
        sprintNote: state && state !== "active" ? SPRINT_NOTES[state] : null,
      },
    ];
  });
};

/**
 * Short label for the dialog and for tests.
 * @param reason - Whether the hours were stored as zero or were never set.
 * @returns "0h" or "no hours".
 */
export const zeroHourReasonLabel = (reason: ZeroHourReason): string =>
  reason === "missing" ? "no hours" : "0h";
