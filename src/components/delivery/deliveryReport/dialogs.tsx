/** Delivery report dialogs: replace-report confirm, loading progress, and the About this report explainer. */
import { DELIVERY_ACTUAL_NOTE, DELIVERY_DURATION_NOTE, DELIVERY_ESTIMATE_NOTE, type DeliveryPreset } from "@/lib/tracker/shared";
import { formatClock, formatRemaining } from "../deliveryLoadClock";
import { LOAD_STEPS, PRESETS } from "./helpers";

/** Confirm before a new report replaces the one on screen. */
export function ReplaceReportDialog({
  replacePreset,
  customFrom,
  customTo,
  onKeep,
  onConfirm,
}: {
  replacePreset: DeliveryPreset;
  customFrom: string;
  customTo: string;
  onKeep: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4"
      onClick={onKeep}
      role="presentation"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="delivery-replace-title"
      >
        <h2 id="delivery-replace-title" className="text-base font-semibold text-slate-900">
          Get another report?
        </h2>
        <p className="mt-2 text-sm text-slate-700">
          This reads Jira again for {PRESETS.find((item) => item.id === replacePreset)?.label ?? "these dates"}
          {replacePreset === "custom" && customFrom && customTo ? ` (${customFrom} to ${customTo})` : ""}. The report
          on screen will be replaced.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="rounded-xl border border-slate-200 px-3 py-1.5 text-sm text-slate-700"
            data-hover-hint="Keep the report that is already on screen."
            onClick={onKeep}
          >
            Keep this report
          </button>
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-sm"
            data-hover-hint="Read Jira again and replace the report on screen."
            onClick={onConfirm}
          >
            Get report
          </button>
        </div>
      </div>
    </div>
  );
}

/** Locked loading dialog while the report list and its detail batches are read. */
export function ReportLoadingDialog({
  detailProgress,
  detailPercent,
  elapsedMs,
  listOverrun,
  remainingMs,
}: {
  detailProgress: { done: number; total: number } | null;
  detailPercent: number;
  elapsedMs: number;
  listOverrun: boolean;
  remainingMs: number;
}) {
  return (
    <div className="jira-sync-loading-backdrop" role="presentation">
      <div
        className="jira-sync-loading-card"
        role="dialog"
        aria-modal="true"
        aria-busy="true"
        aria-labelledby="delivery-loading-title"
      >
        <div className="flex items-center gap-3">
          <span className="jira-sync-loading-spinner" aria-hidden />
          <h2 id="delivery-loading-title" className="min-w-0 flex-1 text-base font-semibold leading-snug">
            Getting the report
          </h2>
        </div>
        <div className="jira-sync-banner-bar mt-3" aria-hidden>
          {detailProgress ? (
            <div className="jira-sync-banner-bar-fill" style={{ width: `${detailPercent}%` }} />
          ) : (
            <div className="jira-sync-banner-bar-indeterminate" />
          )}
        </div>
        <ol className="mt-3 space-y-2" aria-live="polite">
          {LOAD_STEPS.map((label, index) => {
            const current = detailProgress ? index === 1 : index === 0;
            const done = detailProgress != null && index === 0;
            return (
              <li
                key={label}
                className={`flex items-center gap-2 text-[13px] leading-snug ${current ? "font-semibold text-slate-900" : done ? "text-slate-600" : "text-slate-400"}`}
                aria-current={current ? "step" : undefined}
              >
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current text-[11px]">
                  {done ? "✓" : index + 1}
                </span>
                <span className="min-w-0 flex-1">{label}</span>
                {index === 1 && detailProgress ? (
                  <span className="shrink-0 tabular-nums">{detailProgress.done} of {detailProgress.total}</span>
                ) : null}
              </li>
            );
          })}
        </ol>
        <p className="mt-3 text-[13px] font-semibold tabular-nums text-slate-800">
          Elapsed {formatClock(elapsedMs)}
          {listOverrun ? " · past the first estimate" : remainingMs > 0 ? ` · about ${formatRemaining(remainingMs)} left` : " · finishing"}
        </p>
      </div>
    </div>
  );
}

/** Explains the dates, columns and summary cards of the delivery report. */
export const ReportInfo = ({ onClose }: { onClose: () => void }) => (
  <div
    className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
    onClick={onClose}
    role="presentation"
  >
    <div
      className="max-h-[80vh] w-full max-w-lg overflow-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
      onClick={(event) => event.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="delivery-info-title"
    >
      <h2 id="delivery-info-title" className="text-base font-semibold text-slate-900">
        About this report
      </h2>
      <div className="mt-3 space-y-3 text-sm text-slate-700">
        <p>
          A ticket stays when the squad worked it or released it inside the dates. One ticket can be
          more than one of those. Created during the dates is not enough on its own. Done is completed. A Bug, Production Bug, Task,
          Technical Task, or Spike ends at Done, so that Done day is its release. A subtask is not listed when its parent
          is in this squad. When the parent is another squad, our subtask stays and its release date is the parent&apos;s.
          Production is released for every other type. The flags use the status history, not only the status the ticket has today.
        </p>
        <div>
          <p className="font-semibold text-slate-900">Hours</p>
          <p className="mt-1">{DELIVERY_ESTIMATE_NOTE}</p>
          <p className="mt-1">{DELIVERY_ACTUAL_NOTE}</p>
        </div>
        <p>{DELIVERY_DURATION_NOTE}</p>
      </div>
      <div className="mt-4 flex justify-end">
        <button type="button" className="btn-primary px-3 py-1.5 text-sm" data-hover-hint="Close this explanation." onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  </div>
);
