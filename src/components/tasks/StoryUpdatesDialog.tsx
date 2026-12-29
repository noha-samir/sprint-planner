"use client";

/** Dashboard: one story's Updates log (newest first) with a box to add an update. Kept in the app, not in Jira. */
import { useEffect, useState } from "react";
import { STORY_UPDATE_MAX_LENGTH, type StoryUpdateRow } from "@/lib/storyUpdates/shared";
import { formatCommentTime } from "@/lib/tracker/shared";
import type { StoryUpdateResult } from "./taskTable/useStoryUpdates";

type Props = {
  storyName: string;
  /** The story's updates, newest first. */
  updates: StoryUpdateRow[];
  /** Signed-in user's email: they may delete their own updates. */
  currentEmail: string;
  /** The squad's EM or a super admin: may delete any update. */
  canModerate: boolean;
  /** Working days since the last update when the warning shows, else null. */
  staleDays: number | null;
  onAdd: (text: string) => Promise<StoryUpdateResult>;
  onDelete: (id: string) => Promise<StoryUpdateResult>;
  onClose: () => void;
};

/**
 * The Updates log of one story: anyone signed in to the squad reads and adds (up to 280 characters); the writer, the
 * EM or a super admin deletes.
 */
export function StoryUpdatesDialog({
  storyName,
  updates,
  currentEmail,
  canModerate,
  staleDays,
  onAdd,
  onDelete,
  onClose,
}: Props) {
  const [draft, setDraft] = useState("");
  const [posting, setPosting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const me = currentEmail.trim().toLowerCase();
  const length = draft.trim().length;
  const tooLong = length > STORY_UPDATE_MAX_LENGTH;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const add = async () => {
    if (!length || tooLong || posting) return;
    setPosting(true);
    setError(null);
    const result = await onAdd(draft);
    setPosting(false);
    if (result.ok) setDraft("");
    else setError(result.error);
  };

  const remove = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    setError(null);
    const result = await onDelete(id);
    setBusyId(null);
    if (result.ok) setConfirmDeleteId(null);
    else setError(result.error);
  };

  return (
    <div
      className="fixed inset-0 z-[55] flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 pt-[min(8vh,4rem)]"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="flex max-h-[84vh] w-full max-w-xl flex-col rounded-2xl border border-slate-200 bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="story-updates-title"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h3 id="story-updates-title" className="text-lg font-semibold text-slate-900">
              Updates
            </h3>
            <p className="truncate text-[13px] text-slate-600" title={storyName}>
              {storyName || "Untitled story"}
            </p>
          </div>
          <button type="button" className="btn-secondary px-2.5 py-1 text-sm" title="Close updates" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          {staleDays !== null ? (
            <p className="story-update-stale mb-2" role="note">
              ⚠ No update for {staleDays} working days.
            </p>
          ) : null}
          {updates.length === 0 ? (
            <p className="text-[13px] text-slate-500">No updates on this story yet. Write the first one below.</p>
          ) : null}
          <ul className="story-comment-list">
            {updates.map((update) => {
              const own = Boolean(me) && update.authorEmail.trim().toLowerCase() === me;
              const canDelete = own || canModerate;
              const busy = busyId === update.id;
              return (
                <li key={update.id} className="story-comment">
                  <div className="story-comment-meta">
                    <span className="story-comment-author">{update.authorName || "Someone"}</span>
                    <span title={new Date(update.createdAt).toLocaleString()}>{formatCommentTime(update.createdAt)}</span>
                    {canDelete ? (
                      <span className="ml-auto flex gap-1">
                        <button
                          type="button"
                          className="story-comment-action story-comment-action-danger"
                          disabled={busy}
                          title={own ? "Delete your update" : "Delete this update (EM or super admin)"}
                          onClick={() => setConfirmDeleteId(update.id)}
                        >
                          Delete
                        </button>
                      </span>
                    ) : null}
                  </div>
                  <p className="story-comment-text">{update.text}</p>
                  {confirmDeleteId === update.id ? (
                    <div className="story-comment-confirm">
                      <span>Delete this update?</span>
                      <button
                        type="button"
                        className="btn-secondary px-2 py-0.5 text-xs"
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Keep
                      </button>
                      <button
                        type="button"
                        className="story-comment-action story-comment-action-danger"
                        disabled={busy}
                        onClick={() => void remove(update.id)}
                      >
                        {busy ? "Deleting…" : "Delete"}
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>

        <div className="border-t border-slate-200 px-5 py-3">
          {error ? <p className="mb-2 text-[12px] text-rose-700">{error}</p> : null}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void add();
            }}
          >
            <textarea
              className="mention-textarea-input"
              rows={3}
              value={draft}
              maxLength={STORY_UPDATE_MAX_LENGTH * 2}
              disabled={posting}
              placeholder="What changed? e.g. Waiting on the API team, back tomorrow."
              aria-label="New update"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  void add();
                }
              }}
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className={`text-[11px] ${tooLong ? "text-rose-700" : "text-slate-500"}`}>
                {length}/{STORY_UPDATE_MAX_LENGTH} · saved in the app, not in Jira · Ctrl+Enter to send
              </span>
              <button
                type="submit"
                className="btn-primary px-3 py-1.5 text-sm disabled:opacity-50"
                disabled={posting || !length || tooLong}
                title={
                  tooLong
                    ? `Keep it to ${STORY_UPDATE_MAX_LENGTH} characters`
                    : length
                      ? "Add this update"
                      : "Write an update first"
                }
              >
                {posting ? "Saving…" : "Add update"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
