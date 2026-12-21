/** Short hover text for "Needs push": the toolbar's Unpushed filter and a story's Needs push chip. */
import type { JiraPendingChange } from "@/lib/tracker/shared";

/** Stories listed by name before "+N more". */
const MAX_STORIES = 3;
/** Field changes listed per story before "+N more". */
const MAX_CHANGES = 3;
/** Longest value shown for one side of a change. */
const MAX_VALUE = 30;

type ChangeKind = "name" | "status" | "hours" | "people";
const KIND_ORDER: ChangeKind[] = ["status", "hours", "people", "name"];

const kindOf = (field: JiraPendingChange["field"]): ChangeKind => {
  if (field === "status") return "status";
  if (field === "storyName") return "name";
  if (field.endsWith("Hours")) return "hours";
  return "people";
};

const shorten = (value: string): string => (value.length > MAX_VALUE ? `${value.slice(0, MAX_VALUE - 1)}…` : value);

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * What changed, counted by kind over a set of stories (each story counts once per kind), e.g. "status on 2, hours on 1".
 * @param changesPerStory - Each story's pending changes.
 */
export const summarizePendingKinds = (changesPerStory: ReadonlyArray<readonly JiraPendingChange[]>): string => {
  const counts = new Map<ChangeKind, number>();
  for (const changes of changesPerStory) {
    for (const kind of new Set(changes.map((change) => kindOf(change.field)))) {
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
  }
  return KIND_ORDER.filter((kind) => counts.has(kind))
    .map((kind) => `${kind} on ${counts.get(kind)}`)
    .join(", ");
};

/**
 * Hover text for the toolbar's Unpushed filter: one summary line, a few story names, and what a click does.
 * @param stories - Stories with planner edits Jira does not have, in board order.
 * @param filterActive - The Unpushed filter is on.
 */
export const formatNeedsPushToolbarHint = (
  stories: ReadonlyArray<{ name: string; changes: readonly JiraPendingChange[] }>,
  filterActive: boolean,
): string => {
  if (stories.length === 0) return "";
  const kinds = summarizePendingKinds(stories.map((story) => story.changes));
  const names = stories.slice(0, MAX_STORIES).map((story) => shorten(story.name));
  const more = stories.length > names.length ? ` +${stories.length - names.length} more` : "";
  return [
    `${plural(stories.length, "story", "stories")} changed since the last Jira sync${kinds ? `: ${kinds}` : ""}.`,
    `${names.join(", ")}${more}`,
    filterActive ? "Click to turn this filter off." : "Click to show only these. To push: select them → Actions → Push to Jira.",
  ].join("\n");
};

/**
 * Hover text for one story's Needs push chip: when it was last synced, up to three changes, and what a click does.
 * @param changes - The story's pending changes (non-empty).
 * @param lastSyncedLabel - Time of the last pull/push (e.g. "01 Oct 13:20"), or null.
 * @param canPush - The viewer may push (a click pushes this story).
 */
export const formatNeedsPushRowHint = (
  changes: readonly JiraPendingChange[],
  lastSyncedLabel: string | null,
  canPush: boolean,
): string => {
  const shown = changes.slice(0, MAX_CHANGES).map((change) => `${change.label}: ${shorten(change.from)} → ${shorten(change.to)}`);
  if (changes.length > shown.length) shown.push(`+${changes.length - shown.length} more`);
  return [
    `Needs push: ${plural(changes.length, "change", "changes")} Jira doesn't have${lastSyncedLabel ? ` (last synced ${lastSyncedLabel})` : ""}.`,
    ...shown,
    canPush ? "Click to push this story." : "An editor can push it.",
  ].join("\n");
};
