"use client";

import { useState } from "react";
import { copySelectedStoriesToClipboard } from "@/lib/planner/copySelectedStories";
import { zeroHourReasonLabel, type ZeroHourTicket } from "@/lib/planner/zeroHourTickets";

type Props = {
  tickets: ZeroHourTicket[];
  onClose: () => void;
};

/**
 * Lists subtasks with missing or zero hours first, then parents whose development or testing estimate is missing or zero.
 * Copies the rows that have a Jira link, in that same order.
 * @param tickets - Rows from gatherZeroHourTickets.
 * @param onClose - Closes the dialog.
 */
export function ZeroHourTicketsDialog({ tickets, onClose }: Props) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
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
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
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
            No open subtasks with missing or zero hours, and no parents with a missing or zero development or
            testing estimate.
          </p>
        ) : (
          <>
            <p className="mt-2 text-[13px] text-slate-700">
              {tickets.length === 1 ? "1 ticket" : `${tickets.length} tickets`}. Subtasks are listed first. A
              subtask is listed when its own hours are missing or 0. A parent is listed when its development
              estimate or testing estimate is missing or 0. Finished tickets are left out, and so are design,
              test, and automation tickets.
            </p>
            {missingLinks > 0 ? (
              <p className="mt-1 text-[13px] text-slate-600">
                {missingLinks === 1 ? "1 row has" : `${missingLinks} rows have`} no Jira link and will not be
                copied.
              </p>
            ) : null}
            <ul className="mt-3 max-h-80 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2">
              {tickets.map((ticket, index) => (
                <li
                  key={`${ticket.taskId}-${ticket.kind}-${ticket.issueKey}-${index}`}
                  className="flex items-baseline justify-between gap-3 px-1 py-1 text-[13px]"
                >
                  <span className="min-w-0">
                    {ticket.copyable ? (
                      <a
                        href={ticket.link}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-sky-800 underline"
                      >
                        {ticket.issueKey || ticket.storyName}
                      </a>
                    ) : (
                      <span className="font-medium text-slate-800">{ticket.issueKey || ticket.storyName}</span>
                    )}
                    <span className="text-slate-500"> · {ticket.typeLabel}</span>
                    {ticket.issueKey ? <span className="text-slate-700"> · {ticket.storyName}</span> : null}
                    {ticket.copyable ? null : <span className="text-slate-500"> · No Jira link</span>}
                  </span>
                  <span className="shrink-0 text-slate-500">{zeroHourReasonLabel(ticket.reason)}</span>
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
