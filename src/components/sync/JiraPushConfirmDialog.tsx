"use client";

type Props = {
  message: string;
  statusJump: string | null;
  onChoose: (confirmed: boolean) => void;
};

/**
 * One question before a push: what will be sent, and any status walk, with a single yes.
 * @param message - Confirm text, first line is the title.
 * @param statusJump - Stories whose status skips steps, or null.
 * @param onChoose - True pushes. False cancels.
 */
export function JiraPushConfirmDialog({ message, statusJump, onChoose }: Props) {
  const [title, ...body] = message.split("\n").filter((line) => line.trim().length > 0);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 pt-[min(12vh,6rem)]"
      onClick={() => onChoose(false)}
      role="presentation"
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="jira-push-confirm-title"
      >
        <h3 id="jira-push-confirm-title" className="text-lg font-semibold text-slate-900">
          {title || "Push to Jira?"}
        </h3>
        {body.length > 0 ? (
          <div className="mt-2 space-y-2 text-[13px] text-slate-700">
            {body.map((line, index) => (
              <p key={`${index}-${line}`}>{line}</p>
            ))}
          </div>
        ) : null}
        {statusJump ? (
          <p className="mt-3 whitespace-pre-line rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-950">
            {statusJump}
          </p>
        ) : null}
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-sm"
            title="Don't push anything"
            onClick={() => onChoose(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-sm"
            title="Push these stories to Jira"
            onClick={() => onChoose(true)}
          >
            Push
          </button>
        </div>
      </div>
    </div>
  );
}
