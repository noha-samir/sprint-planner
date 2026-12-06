"use client";

import type { MarkProgressScope } from "@/lib/planner/markProgressScope";

type Props = {
  emCount: number;
  technicalCount: number;
  onChoose: (scope: MarkProgressScope | null) => void;
};

/**
 * Asks whether Mark Progress replans EM stories only, or EM stories and technical tasks.
 * @param emCount - EM stories on the current board.
 * @param technicalCount - Technical tasks that are not already EM stories.
 * @param onChoose - The scope to mark, or null to cancel.
 */
export function MarkProgressDialog({ emCount, technicalCount, onChoose }: Props) {
  const withTechnical = emCount + technicalCount;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 pt-[min(12vh,6rem)]"
      onClick={() => onChoose(null)}
      role="presentation"
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mark-progress-title"
      >
        <h3 id="mark-progress-title" className="text-lg font-semibold text-slate-900">
          Mark progress from now?
        </h3>
        <p className="mt-2 text-[13px] text-slate-700">
          Cur UAT and Production dates replan from the current time for the stories you include. Other
          stories keep their current dates.
        </p>
        <p className="mt-3 text-[13px] text-slate-700">
          {emCount} EM {emCount === 1 ? "story" : "stories"}
          {technicalCount > 0
            ? `, and ${technicalCount} technical ${technicalCount === 1 ? "task" : "tasks"} that can be included with them`
            : ". No technical tasks are waiting to be included"}
          .
        </p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-sm"
            title="Leave Cur dates as they are"
            onClick={() => onChoose(null)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-sm"
            title="Replan EM stories only"
            onClick={() => onChoose("em")}
          >
            EM only ({emCount})
          </button>
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-sm"
            title="Replan EM stories and technical tasks"
            onClick={() => onChoose("em-and-technical")}
          >
            EM and technical ({withTechnical})
          </button>
        </div>
      </div>
    </div>
  );
}
