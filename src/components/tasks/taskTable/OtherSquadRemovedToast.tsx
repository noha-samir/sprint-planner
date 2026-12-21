"use client";

/**
 * Notice after the Dashboard's Squad check: stories removed because Jira gives them to another squad, and Jira links
 * refused (cleared from their row) for the same reason.
 */
import { FloatingToast, ToastDismissButton } from "@/components/layout/FloatingToast";
import type { OtherSquadStory } from "@/lib/planner/otherSquadStories";

const MAX_SHOWN = 6;

const count = (items: readonly unknown[], one: string, many: string) =>
  `${items.length} ${items.length === 1 ? one : many}`;

function StoryList({ stories }: { stories: OtherSquadStory[] }) {
  const shown = stories.slice(0, MAX_SHOWN);
  const extra = stories.length - shown.length;
  return (
    <ul className="mt-1 space-y-0.5 text-[12px] text-amber-950">
      {shown.map((story) => (
        <li key={`${story.taskId}-${story.key}`} className="truncate" title={`${story.key} ${story.storyName}`}>
          {story.link ? (
            <a
              href={story.link}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline decoration-dotted underline-offset-2"
              title={`Open ${story.key} in Jira`}
            >
              {story.key}
            </a>
          ) : (
            <span className="font-semibold">{story.key}</span>
          )}{" "}
          {story.storyName || "Untitled story"}{" "}
          <span className="text-amber-800">→ {story.squad}</span>
        </li>
      ))}
      {extra > 0 ? <li className="text-amber-800">and {extra} more</li> : null}
    </ul>
  );
}

/**
 * Lists the removed stories and refused links (key, name and the squad Jira names) until dismissed.
 * @param removed - Stories the check removed from the board.
 * @param refused - Rows whose new Jira link was cleared.
 * @param onDismiss - Hides the notice.
 */
export function OtherSquadRemovedToast({
  removed,
  refused,
  onDismiss,
}: {
  removed: OtherSquadStory[];
  refused: OtherSquadStory[];
  onDismiss: () => void;
}) {
  if (removed.length === 0 && refused.length === 0) return null;
  return (
    <FloatingToast onDismiss={onDismiss}>
      <div className="jira-pull-suggest" role="status">
        <div className="min-w-0 flex-1 space-y-1.5">
          {removed.length > 0 ? (
            <div>
              <p className="text-[13px] font-semibold text-amber-950">
                {count(removed, "story", "stories")} removed from this board
              </p>
              <p className="text-[12px] leading-snug text-amber-900">
                Jira&apos;s Squad field gives {removed.length === 1 ? "it" : "them"} to another squad. If that is wrong,
                fix the Squad field in Jira and pull again.
              </p>
              <StoryList stories={removed} />
            </div>
          ) : null}
          {refused.length > 0 ? (
            <div>
              <p className="text-[13px] font-semibold text-amber-950">
                {count(refused, "Jira link", "Jira links")} not added
              </p>
              <p className="text-[12px] leading-snug text-amber-900">
                Jira gives {refused.length === 1 ? "that story" : "those stories"} to another squad, so the link was
                cleared from the row.
              </p>
              <StoryList stories={refused} />
            </div>
          ) : null}
        </div>
        <ToastDismissButton onClick={onDismiss} />
      </div>
    </FloatingToast>
  );
}
