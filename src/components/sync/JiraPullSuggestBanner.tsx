"use client";

import type { PullSuggestStory } from "@/lib/tracker/shared";
import { FloatingToast, ToastDismissButton } from "@/components/layout/FloatingToast";

type NewStory = {
  key: string;
  summary: string;
};

type Props = {
  changed: PullSuggestStory[];
  newStories: NewStory[];
  busy: boolean;
  onPull: () => void;
  onDismiss: () => void;
};

const MAX_NAMES = 8;

/**
 * Home banner when Jira changed some stories or has tickets that are not on the board.
 * Pull refreshes the listed stories and adds the new tickets. It does not refresh the rest of the board.
 * @param changed - Stories Jira updated that the planner did not edit.
 * @param newStories - Tickets Jira has that are not on the board yet.
 * @param busy - True while a Jira sync is already running.
 * @param onPull - Runs the pull.
 * @param onDismiss - Hides the banner until the next open or the 3-hour check.
 */
export function JiraPullSuggestBanner({ changed, newStories, busy, onPull, onDismiss }: Props) {
  const chips = [
    ...newStories.map((story) => ({ id: `new-${story.key}`, label: story.summary || story.key })),
    ...changed.map((story) => ({ id: `changed-${story.taskId}`, label: story.storyName })),
  ];
  const shown = chips.slice(0, MAX_NAMES);
  const extra = chips.length - shown.length;
  const newNoun = newStories.length === 1 ? "ticket" : "tickets";
  const changedNoun = changed.length === 1 ? "story" : "stories";
  const titleParts = [
    newStories.length > 0 ? `${newStories.length} new ${newNoun}` : null,
    changed.length > 0 ? `${changed.length} changed ${changedNoun}` : null,
  ].filter(Boolean);

  return (
    <FloatingToast>
      <div className="jira-pull-suggest" role="status">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-amber-950">Jira has {titleParts.join(" and ")}</p>
          <p className="mt-0.5 text-[12px] leading-snug text-amber-900">
            {changed.length > 0 && newStories.length > 0
              ? `Pull updates ${changed.length === 1 ? "that story" : "those stories"} and adds the new tickets.`
              : changed.length > 0
                ? `Pull updates ${changed.length === 1 ? "that story" : "those stories"}.`
                : "Pull adds these tickets to the board."}{" "}
            The rest of the board stays as it is, including stories you edited here.
          </p>
          {shown.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {shown.map((chip) => (
                <span key={chip.id} className="jira-sync-banner-story-chip" title={chip.label}>
                  {chip.label}
                </span>
              ))}
              {extra > 0 ? <span className="jira-sync-banner-story-chip">and {extra} more</span> : null}
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-sm"
            disabled={busy}
            title="Hide this until the dashboard opens again, or until the next 3-hour check"
            onClick={onDismiss}
          >
            Not now
          </button>
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-sm"
            disabled={busy}
            title={
              changed.length > 0 && newStories.length > 0
                ? "Pull the stories Jira changed and add the new tickets"
                : changed.length > 0
                  ? "Pull the stories Jira changed"
                  : "Add the new tickets to the board"
            }
            onClick={onPull}
          >
            Pull
          </button>
          <ToastDismissButton onClick={onDismiss} />
        </div>
      </div>
    </FloatingToast>
  );
}
