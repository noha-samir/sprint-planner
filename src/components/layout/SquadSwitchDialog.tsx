"use client";

type Props = {
  fromName: string;
  toName: string;
  busy: boolean;
  onChoose: (confirmed: boolean) => void;
};

/**
 * Asks before leaving the current squad. Confirm saves that squad, then opens the other one.
 * @param fromName - Squad on screen now.
 * @param toName - Squad the user picked.
 * @param busy - True while the current squad is being saved.
 * @param onChoose - True switches. False stays.
 */
export function SquadSwitchDialog({ fromName, toName, busy, onChoose }: Props) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 pt-[min(12vh,6rem)]"
      onClick={() => {
        if (!busy) onChoose(false);
      }}
      role="presentation"
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="squad-switch-title"
      >
        <h3 id="squad-switch-title" className="text-lg font-semibold text-slate-900">
          Switch to {toName}?
        </h3>
        <div className="mt-2 space-y-2 text-[13px] text-slate-700">
          <p>{fromName} will be saved first.</p>
          <p>
            Dashboard, Timeline, Sprint settings, People, Jira, Delivery, History, and User management then open
            for {toName}.
          </p>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-sm"
            disabled={busy}
            title="Stay on this squad"
            onClick={() => onChoose(false)}
          >
            Stay
          </button>
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-sm"
            disabled={busy}
            title={`Save ${fromName} and open ${toName}`}
            onClick={() => onChoose(true)}
          >
            {busy ? "Saving…" : "Switch"}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Blocks the planner while a squad switch saves and loads, then every page updates together.
 * @param toName - Squad being opened.
 */
export function SquadSwitchLoading({ toName }: { toName: string }) {
  return (
    <div className="jira-sync-loading-backdrop z-[70]" role="presentation">
      <div
        className="jira-sync-loading-card"
        role="dialog"
        aria-busy="true"
        aria-modal="true"
        aria-labelledby="squad-switch-loading-title"
      >
        <div className="flex items-center gap-3">
          <span className="jira-sync-loading-spinner" aria-hidden />
          <h3 id="squad-switch-loading-title" className="min-w-0 flex-1 text-base font-semibold leading-snug">
            Switching to {toName}
          </h3>
        </div>
        <div className="jira-sync-banner-bar mt-3" aria-hidden>
          <div className="jira-sync-banner-bar-indeterminate" />
        </div>
        <p className="mt-3 text-[13px] leading-snug opacity-90">
          The dashboard, people, Jira, delivery, and the other pages open for {toName} together.
        </p>
      </div>
    </div>
  );
}
