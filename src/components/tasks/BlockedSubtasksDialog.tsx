"use client";

/**
 * Dashboard: the blocked sub-tasks of one story (from the "⛔ N sub-task(s) blocked" flag) and, for the EM or a super
 * admin, the question "Make the story Blocked too?" with Block story / Keep status.
 */
import { useEffect, useState } from "react";
import type { BlockedSubtaskRow } from "@/lib/storyUpdates/shared";
import type { StoryUpdateResult } from "./taskTable/useStoryUpdates";

type Props = {
  storyName: string;
  rows: BlockedSubtaskRow[];
  /** Jira link of a sub-task key, or "" when the story has no Jira link. */
  subtaskHref: (key: string) => string;
  /** Why there is no question, when there is none: the story is Blocked, the EM said No, or this user can't answer. */
  reason: "ask" | "storyBlocked" | "answeredNo" | "notEm";
  onBlock: () => void;
  onKeep: () => Promise<StoryUpdateResult>;
  onClose: () => void;
};

const REASON_TEXT: Record<Exclude<Props["reason"], "ask">, string> = {
  storyBlocked: "The story is already Blocked.",
  answeredNo: "The EM chose to keep the story's status. They are asked again only if another sub-task gets blocked.",
  notEm: "Only the squad's EM or a super admin can make the story Blocked.",
};

/** Lists a story's blocked sub-tasks; the EM (or super admin) blocks the story or keeps its status from here. */
export function BlockedSubtasksDialog({ storyName, rows, subtaskHref, reason, onBlock, onKeep, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const count = rows.length;
  const noun = count === 1 ? "sub-task" : "sub-tasks";

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const keep = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await onKeep();
    setBusy(false);
    if (result.ok) onClose();
    else setError(result.error);
  };

  return (
    <div
      className="fixed inset-0 z-[55] flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 pt-[min(12vh,6rem)]"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="blocked-dialog w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="blocked-dialog-title"
      >
        <h3 id="blocked-dialog-title" className="flex items-start gap-2 text-base font-semibold text-slate-900">
          <span aria-hidden>⛔</span>
          <span>
            {count === 1 ? "A sub-task" : `${count} sub-tasks`} of <q className="font-semibold">{storyName}</q>{" "}
            {count === 1 ? "is" : "are"} blocked
          </span>
        </h3>
        <p className="mt-1 text-[12px] text-slate-500">As of the last Pull or Push.</p>
        <ul className="blocked-dialog-list" aria-label={`Blocked ${noun}`}>
          {rows.map((row) => {
            const href = subtaskHref(row.key);
            return (
              <li key={row.key} className="blocked-dialog-row">
                {href ? (
                  <a href={href} target="_blank" rel="noreferrer" className="blocked-dialog-key" title="Open in Jira">
                    {row.key} ↗
                  </a>
                ) : (
                  <span className="blocked-dialog-key">{row.key}</span>
                )}
                <span className="min-w-0 flex-1 truncate text-slate-700" title={row.label}>
                  {row.label}
                  {row.assigneeName ? <span className="text-slate-500"> · {row.assigneeName}</span> : null}
                </span>
                <span className="blocked-dialog-status">{row.status}</span>
              </li>
            );
          })}
        </ul>
        {reason === "ask" ? (
          <>
            <p className="mt-4 text-sm font-semibold text-slate-900">Make the story Blocked too?</p>
            <ul className="mt-1.5 space-y-1 text-[13px] text-slate-700">
              <li>
                <strong>Block story:</strong> its status becomes Blocked on the board; Push sends it to Jira.
              </li>
              <li>
                <strong>Keep status:</strong> the flag stays; you are asked again only if another sub-task gets
                blocked. This answer counts for everyone.
              </li>
            </ul>
          </>
        ) : (
          <p className="mt-4 text-[13px] text-slate-600">{REASON_TEXT[reason]}</p>
        )}
        {error ? (
          <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-800" role="alert">
            {error}
          </p>
        ) : null}
        <div className="mt-4 flex justify-end gap-2">
          {reason === "ask" ? (
            <>
              <button
                type="button"
                className="btn-secondary px-3 py-1.5 text-sm"
                disabled={busy}
                title="Keep the status. The flag stays; the question comes back only when another sub-task gets blocked."
                onClick={() => void keep()}
              >
                {busy ? "Saving…" : "Keep status"}
              </button>
              <button
                type="button"
                className="btn-danger px-3 py-1.5 text-sm"
                disabled={busy}
                title="Set this story's status to Blocked (push it to send it to Jira)"
                onClick={() => {
                  onBlock();
                  onClose();
                }}
              >
                Block story
              </button>
            </>
          ) : (
            <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={onClose}>
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
