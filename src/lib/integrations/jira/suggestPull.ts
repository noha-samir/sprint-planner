import type { Task } from "@/lib/scheduler/types";
import type { RemoteChangedTask } from "./remoteChanges";
import { isTaskEligibleForJiraPull } from "./syncEligibility";
import { listJiraPendingChanges } from "./syncedFields";

/** How often the open dashboard asks again about Jira changes. */
export const PULL_SUGGEST_INTERVAL_MS = 3 * 60 * 60 * 1000;

export type PullSuggestStory = {
  taskId: string;
  storyName: string;
};

/**
 * Linked stories that have been synced and have no planner edits waiting to push.
 * These are the only rows the home banner asks Jira about.
 * @param tasks - Current planner stories.
 * @returns Stories safe to check. Never-synced and locally edited stories are left out.
 */
export const tasksEligibleForPullSuggestion = (tasks: Task[]): Task[] =>
  tasks.filter(
    (task) =>
      isTaskEligibleForJiraPull(task) &&
      Boolean(task.jira?.lastPulledAt || task.jira?.lastPushedAt) &&
      listJiraPendingChanges(task).length === 0,
  );

/**
 * Stories the home banner will refresh: the ones it sensed, still linked, and not edited in the planner.
 * A story edited after the banner appeared is left out. Other linked stories are not pulled.
 * @param tasks - Current planner stories.
 * @param suggested - Stories the banner offered because Jira changed them.
 * @returns Those stories, in banner order, that Pull may still update.
 */
export const tasksForSuggestedPull = (tasks: Task[], suggested: PullSuggestStory[]): Task[] => {
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const picked: Task[] = [];
  const seen = new Set<string>();
  for (const story of suggested) {
    if (seen.has(story.taskId)) continue;
    const task = taskById.get(story.taskId);
    if (!task || !isTaskEligibleForJiraPull(task) || listJiraPendingChanges(task).length > 0) continue;
    seen.add(story.taskId);
    picked.push(task);
  }
  return picked;
};

/**
 * Stories the home banner may offer to pull.
 * Jira updated the story after the last sync, and the planner still matches that sync.
 * Never-synced stories and stories edited in the planner stay on the push dialog.
 * @param tasks - Current planner stories.
 * @param remoteChanges - Result of the remote-change check.
 * @returns Stories safe to pull, in the order Jira reported them.
 */
export const storiesSafeToSuggestPull = (
  tasks: Task[],
  remoteChanges: RemoteChangedTask[],
): PullSuggestStory[] => {
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const stories: PullSuggestStory[] = [];
  for (const change of remoteChanges) {
    if (change.neverPulled) continue;
    const task = taskById.get(change.taskId);
    if (!task || !tasksEligibleForPullSuggestion([task]).length) continue;
    stories.push({
      taskId: task.id,
      storyName: task.storyName.trim() || task.storyLink.trim() || task.id,
    });
  }
  return stories;
};
