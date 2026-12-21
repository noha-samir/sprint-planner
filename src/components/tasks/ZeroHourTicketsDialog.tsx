"use client";

/** Dashboard → Tasks → Zero-hour tickets: the squad's 0-hour stories and sub-tasks, grouped by story. */
import { useState } from "react";
import { copySelectedStoriesToClipboard } from "@/lib/planner/copySelectedStories";
import { zeroHourReasonLabel, type ZeroHourStoryGroup, type ZeroHourTicket } from "@/lib/planner/zeroHourTickets";

type Props = {
  groups: ZeroHourStoryGroup[];
  onClose: () => void;
};

/** A ticket key: a Jira link when there is one, plain text otherwise. */
function TicketKey({ text, link }: { text: string; link: string }) {
  return link ? (
    <a href={link} target="_blank" rel="noreferrer" className="font-medium text-sky-800 underline">
      {text}
    </a>
  ) : (
    <span className="font-medium text-slate-800">{text}</span>
  );
}

/**
 * Lists each story whose development or testing estimate is missing or zero, or that has sub-tasks with missing or
 * zero hours, with those sub-tasks under it. Copies the listed tickets that have a Jira link, in the order shown.
 * @param groups - Rows from groupZeroHourTicketsByStory.
 * @param onClose - Closes the dialog.
 */
export function ZeroHourTicketsDialog({ groups, onClose }: Props) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const tickets: ZeroHourTicket[] = groups.flatMap((group) => [...(group.story ? [group.story] : []), ...group.subtasks]);
  const copyable = tickets.filter((ticket) => ticket.copyable);
  const missingLinks = tickets.length - copyable.length;

  const copyLinks = async () => {
    if (copyable.length === 0) {
      return;
    }
    try {
      await copySelectedStoriesToClipboard(
        copyable.map((ticket) => ({
          storyName: ticket.label,
          storyLink: ticket.link,
        })),
      );
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 pt-[min(12vh,6rem)]"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="zero-hour-tickets-title"
      >
        <h3 id="zero-hour-tickets-title" className="text-lg font-semibold text-slate-900">
          Zero-hour tickets
        </h3>
        {tickets.length === 0 ? (
          <p className="mt-2 text-[13px] text-slate-700">
            No stories with a missing or zero development or testing estimate, and no open sub-tasks with missing or
            zero hours.
          </p>
        ) : (
          <>
            <p className="mt-2 text-[13px] text-slate-700">
              {tickets.length === 1 ? "1 ticket" : `${tickets.length} tickets`} in{" "}
              {groups.length === 1 ? "1 story" : `${groups.length} stories`}, each story with its sub-tasks under it. A
              story is listed when its development or testing estimate is missing or 0 (&quot;hours set&quot; when
              only its sub-tasks are); a sub-task when its own hours are. Every sprint of the squad is included (a tag
              marks stories outside the open sprint). Finished, Blocked and Production tickets are left out, and so are
              design, test, and automation tickets.
            </p>
            {missingLinks > 0 ? (
              <p className="mt-1 text-[13px] text-slate-600">
                {missingLinks === 1 ? "1 row has" : `${missingLinks} rows have`} no Jira link and will not be
                copied.
              </p>
            ) : null}
            <ul className="mt-3 max-h-96 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2" aria-label="Stories">
              {groups.map((group) => (
                <li key={group.taskId} className="px-1 py-1" aria-label={group.issueKey || group.storyName}>
                  <div className="flex items-baseline justify-between gap-3 text-[13px]">
                    <span className="min-w-0">
                      <TicketKey text={group.issueKey || group.storyName} link={group.link} />
                      <span className="text-slate-500"> · {group.typeLabel}</span>
                      {group.issueKey ? <span className="text-slate-700"> · {group.storyName}</span> : null}
                      {group.link ? null : <span className="text-slate-500"> · No Jira link</span>}
                      {group.sprintNote ? (
                        <span className="ml-1.5 rounded bg-slate-100 px-1 py-px text-[11px] text-slate-500">
                          {group.sprintNote}
                        </span>
                      ) : null}
                    </span>
                    <span className={`shrink-0 ${group.story ? "text-slate-500" : "text-slate-400"}`}>
                      {group.story ? zeroHourReasonLabel(group.story.reason) : "hours set"}
                    </span>
                  </div>
                  {group.subtasks.length > 0 ? (
                    <ul className="ml-3 mt-0.5 space-y-0.5 border-l-2 border-slate-200 pl-2" aria-label="Sub-tasks">
                      {group.subtasks.map((subtask) => (
                        <li
                          key={`${subtask.taskId}-${subtask.issueKey}`}
                          className="flex items-baseline justify-between gap-3 text-[12px]"
                        >
                          <span className="min-w-0">
                            <TicketKey text={subtask.issueKey} link={subtask.link} />
                            <span className="text-slate-500"> · Sub-task</span>
                          </span>
                          <span className="shrink-0 text-slate-500">{zeroHourReasonLabel(subtask.reason)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          {copyState === "copied" ? (
            <span className="mr-auto text-[13px] text-slate-600">
              Copied {copyable.length === 1 ? "1 link" : `${copyable.length} links`}.
            </span>
          ) : null}
          {copyState === "error" ? (
            <span className="mr-auto text-[13px] text-rose-700">Could not copy ticket links.</span>
          ) : null}
          <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={onClose}>
            Close
          </button>
          {tickets.length > 0 && copyable.length > 0 ? (
            <button type="button" className="btn-primary px-3 py-1.5 text-sm" onClick={() => void copyLinks()}>
              Copy links ({copyable.length})
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
