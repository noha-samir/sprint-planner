/**
 * Updates log and blocked sub-tasks: the rules the Dashboard and the server share (browser-safe). An update is a short
 * note on a story (its last touch point); a story with no new update for 5 working days shows a warning, only when it
 * had at least one update and is still open. A blocked sub-task flags its story; the EM is asked "Make story Blocked?".
 */
import { addDays, parseISO } from "date-fns";
import { dateKey, weekendDaysOf } from "@/lib/scheduler/calendar";
import { isBlockedTaskStatus, isExcludedFromSchedule, isReleasedTaskStatus } from "@/lib/scheduler/taskStatus";
import type { Config, Task } from "@/lib/scheduler/types";

/** Longest update, in characters. */
export const STORY_UPDATE_MAX_LENGTH = 280;
/** Working days without an update before an open story shows the warning. */
export const STALE_UPDATE_WORKING_DAYS = 5;

/** One update as the Dashboard shows it. */
export type StoryUpdateRow = {
  id: string;
  taskId: string;
  text: string;
  authorEmail: string;
  authorName: string;
  /** ISO time. */
  createdAt: string;
};

/** GET /api/board/story-updates: the squad's updates (newest first) and the EM's "No" answers per story. */
export type StoryUpdatesPayload = {
  updates: StoryUpdateRow[];
  /** Story id → blocked sub-task keys the EM already said No for. */
  blockedAcks: Record<string, string[]>;
};

/** Finished work needs no more updates (no warning): Production, Done, Closed, Cancelled, Discoped. */
export const isFinishedForUpdates = (status: string): boolean =>
  isReleasedTaskStatus(status) || isExcludedFromSchedule(status);

/**
 * Working days after `fromIso`'s day up to `now`'s day: weekends and public holidays are skipped.
 * @example Last update on Sunday, now Wednesday (Friday–Saturday weekend): 3.
 */
export const workingDaysSince = (
  fromIso: string,
  now: Date,
  config: Pick<Config, "weekendDays" | "extraHolidays">,
): number => {
  const from = parseISO(fromIso);
  if (Number.isNaN(from.getTime())) return 0;
  const weekend = weekendDaysOf(config);
  const holidays = new Set(config.extraHolidays ?? []);
  const endKey = dateKey(now);
  let count = 0;
  let cursor = addDays(new Date(from.getFullYear(), from.getMonth(), from.getDate()), 1);
  for (let guard = 0; dateKey(cursor) <= endKey && guard < 800; guard += 1) {
    if (!weekend.includes(cursor.getDay()) && !holidays.has(dateKey(cursor))) count += 1;
    cursor = addDays(cursor, 1);
  }
  return count;
};

/**
 * Working days since the story's last update when that is 5 or more and the story is still open, else null.
 * A story that never had an update gets no warning.
 */
export const staleUpdateDays = (
  task: Pick<Task, "status">,
  lastUpdateIso: string | undefined,
  now: Date,
  config: Pick<Config, "weekendDays" | "extraHolidays">,
): number | null => {
  if (!lastUpdateIso || isFinishedForUpdates(task.status)) return null;
  const days = workingDaysSince(lastUpdateIso, now, config);
  return days >= STALE_UPDATE_WORKING_DAYS ? days : null;
};

/** One Blocked sub-task as the "sub-task blocked" dialog lists it. */
export type BlockedSubtaskRow = { key: string; label: string; assigneeName: string; status: string };

const SUBTASK_ROLE_LABELS: Record<NonNullable<Task["jira"]>["subtasks"][number]["role"], string> = {
  fe: "Front-end",
  be: "Back-end",
  android: "Android",
  ios: "iOS",
};

/**
 * The story's Blocked sub-tasks (role sub-tasks first, then other sub-tasks), one row per key, as of the last Pull or
 * Push.
 */
export const blockedSubtaskRows = (task: Pick<Task, "jira">): BlockedSubtaskRow[] => {
  const rows: BlockedSubtaskRow[] = [
    ...(task.jira?.subtasks ?? []).map((row) => ({
      key: row.key,
      label: SUBTASK_ROLE_LABELS[row.role] ?? row.role,
      assigneeName: row.assigneeName ?? "",
      status: row.status ?? "",
    })),
    ...(task.jira?.otherSubtasks ?? []).map((row) => ({
      key: row.key,
      label: row.summary,
      assigneeName: "",
      status: row.status ?? "",
    })),
  ];
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (!row.status || !isBlockedTaskStatus(row.status) || seen.has(row.key)) return false;
    seen.add(row.key);
    return true;
  });
};

/** Keys of the story's Blocked sub-tasks (role and other sub-tasks), as of the last Pull or Push. */
export const blockedSubtaskKeys = (task: Pick<Task, "jira">): string[] => blockedSubtaskRows(task).map((row) => row.key);

/**
 * True when the EM still has to answer "Make story Blocked?": a sub-task is Blocked, the story isn't, and the EM's last
 * "No" did not cover every blocked sub-task.
 * @param ackKeys - Blocked sub-task keys the EM already said No for.
 */
export const needsBlockedQuestion = (task: Pick<Task, "status" | "jira">, ackKeys: readonly string[] | undefined): boolean => {
  if (isBlockedTaskStatus(task.status)) return false;
  const answered = new Set(ackKeys ?? []);
  return blockedSubtaskKeys(task).some((key) => !answered.has(key));
};

/**
 * "Last update" sort: the oldest last update first, stories with no update at the end; board order is kept among
 * equals. Each story is sorted on its own.
 * @param lastUpdateById - Story id → ISO time of its latest update.
 */
export const sortTasksByLastUpdate = (tasks: readonly Task[], lastUpdateById: ReadonlyMap<string, string>): Task[] =>
  tasks
    .map((task, index) => ({ task, index, at: lastUpdateById.get(task.id) }))
    .sort((a, b) => {
      if (a.at && b.at) return a.at < b.at ? -1 : a.at > b.at ? 1 : a.index - b.index;
      if (a.at || b.at) return a.at ? -1 : 1;
      return a.index - b.index;
    })
    .map((row) => row.task);

/** Story id → its latest update (the list is newest first). */
export const latestUpdateByTask = (updates: readonly StoryUpdateRow[]): Map<string, StoryUpdateRow> => {
  const latest = new Map<string, StoryUpdateRow>();
  for (const update of updates) {
    const current = latest.get(update.taskId);
    if (!current || update.createdAt > current.createdAt) latest.set(update.taskId, update);
  }
  return latest;
};
