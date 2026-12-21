/** Dashboard pull banner after a pull finishes: drop the stories that pull handled, hide the banner when none are left. */
import type { PullSuggestModel } from "./helpers";

/**
 * The pull suggestion left after a pull: changed stories that pulled without error and new tickets that are now on the
 * board are dropped. Null when nothing is left (the banner hides until the next check finds a new reason).
 * @param suggestion - The banner's current suggestion (null when hidden).
 * @param pulledTaskIds - Board rows the pull finished without error.
 * @param boardIssueKeys - Jira keys (upper case) of the stories now on the board.
 */
export const pullSuggestionAfterPull = (
  suggestion: PullSuggestModel | null,
  pulledTaskIds: ReadonlySet<string>,
  boardIssueKeys: ReadonlySet<string>,
): PullSuggestModel | null => {
  if (!suggestion) return null;
  const changed = suggestion.changed.filter((story) => !pulledTaskIds.has(story.taskId));
  const newStories = suggestion.newStories.filter((story) => !boardIssueKeys.has(story.key.trim().toUpperCase()));
  if (changed.length === 0 && newStories.length === 0) return null;
  if (changed.length === suggestion.changed.length && newStories.length === suggestion.newStories.length) return suggestion;
  return { changed, newStories };
};
