/** Story dialogs of the dashboard table: timeline, tags, todo list and the remove confirmation. */
import { StoryPhaseFlow } from "@/components/timeline/StoryPhaseFlow";
import type { StoryPhase } from "@/lib/scheduler/currentPhase";
import { storyPhasePlanFromTask } from "@/lib/scheduler/storyTimelineEntries";
import type { ScheduledTask, Task, TaskReplanStep } from "@/lib/scheduler/types";
import { fmt, replanStepOptions, replanStepSelectValue, splitTodoLines, storyHref } from "./helpers";

/**
 * One story's schedule flow with its release dates and the replan step.
 * @param noReleaseLabel - Shown instead of dates when the status has no release (e.g. pending on EM).
 * @param needsRemark - The story waits for Mark Progress Now.
 */
export function StoryTimelineDialog({ task, computed, noReleaseLabel, needsRemark, isEditor, currentPhase, onReplanStepChange, onClose }: {
  task: Task;
  computed: ScheduledTask;
  noReleaseLabel: string | null;
  needsRemark: boolean;
  isEditor: boolean;
  currentPhase: StoryPhase;
  onReplanStepChange: (step: TaskReplanStep) => void;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={() => onClose()}
    >
      <div
        className="max-h-[85vh] w-full max-w-6xl overflow-auto rounded-2xl border border-slate-300 bg-white p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">
              Story Timeline:{" "}
              {(() => {
                const href = storyHref(task.storyLink);
                const label =
                  task.storyName ||
                  task.storyLink ||
                  task.id;
                return href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-700 underline"
                >
                  {label}
                </a>
                ) : (
                  label
                );
              })()}
            </h3>
            <p className="text-sm text-slate-600">
              Status: {task.status}
              {" · "}
              UAT release:{" "}
              {noReleaseLabel ??
                (computed.releaseDate
                  ? fmt(computed.releaseDate)
                  : "Pending schedule")}
              {noReleaseLabel ? (
                <>
                  {" · "}
                  Production: {noReleaseLabel}
                </>
              ) : computed.productionReleaseDate ? (
                <>
                  {" · "}
                  Production: {fmt(computed.productionReleaseDate)}
                </>
              ) : null}
            </p>
            {computed.bufferEnd &&
            computed.releaseDate &&
            Math.abs(
              computed.bufferEnd.getTime() -
                computed.releaseDate.getTime(),
            ) > 60_000 ? (
              <p className="mt-1 text-[12px] text-slate-500">
                Schedule work ends {fmt(computed.bufferEnd)} (last phase). UAT release can
                differ when release-group alignment or Mark Progress freeze applies — use{" "}
                <span className="font-semibold">Mark Progress Now</span> to refresh both together.
              </p>
            ) : null}
            {needsRemark ? (
              <p className="mt-1 text-[12px] font-medium text-violet-800">
                Need remark: this story needs Mark Progress Now to refresh Cur dates after hours/schedule edits.
              </p>
            ) : null}
            {isEditor ? (
              <label className="mt-2 flex items-center gap-2 text-[13px] font-medium text-slate-700">
                <span>Replan from step:</span>
                <select
                  className="field-input w-auto min-w-[13.5rem] px-2 py-1 text-[13px]"
                  value={replanStepSelectValue(task.replanFromStep)}
                  onChange={(event) => onReplanStepChange(event.target.value as TaskReplanStep)}
                >
                  {replanStepOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <p className="mt-1 text-[12px] text-slate-500">
              {task.replanFromStep === "Buffer"
                ? "Legacy buffer-only replan — only buffer hours remain scheduled."
                : replanStepOptions.find(
                    (option) => option.value === replanStepSelectValue(task.replanFromStep),
                  )?.hint}
            </p>
          </div>
          <button
            className="btn-secondary px-2 py-1 text-[13px]"
            title="Close the timeline"
            onClick={() => onClose()}
          >
            Close
          </button>
        </div>
        <div className="mb-3 flex flex-wrap gap-2 text-[13px]">
          {(task.integrationFlags?.needsDevOps ?? false) && (
            <span className="tag bg-violet-100 text-violet-800">DevOps Needed</span>
          )}
          {(task.integrationFlags?.needsCdc ?? false) && (
            <span className="tag bg-violet-100 text-violet-800">CDC Needed</span>
          )}
          {(task.integrationFlags?.needsDbSync ?? false) && (
            <span className="tag bg-violet-100 text-violet-800">DB Sync Needed</span>
          )}
          {(task.integrationFlags?.needsOtherSquad ?? false) && (
            <span className="tag bg-violet-100 text-violet-800">Other Squad Needed</span>
          )}
          {(task.integrationFlags?.needsThirdParty ?? false) && (
            <span className="tag bg-violet-100 text-violet-800">Third Party Needed</span>
          )}
        </div>
        <section className="mt-1">
          <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">Schedule flow</h4>
          <StoryPhaseFlow
            task={computed}
            currentPhase={currentPhase}
            phasePlan={storyPhasePlanFromTask(task)}
          />
        </section>
      </div>
    </div>
  );
}

/**
 * Add and remove a story's tags (up to 20, each up to 48 characters).
 * @param draft - Text of the new-tag field (kept by the table).
 * @param onPatch - Saves a change to the story.
 */
export function StoryTagsDialog({ task, draft, onDraftChange, onPatch, onClose }: {
  task: Task;
  draft: string;
  onDraftChange: (value: string) => void;
  onPatch: (patch: Partial<Task>) => void;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[55] flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 pt-[min(12vh,6rem)]"
      onClick={() => {
        onClose();
      }}
      role="presentation"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-tags-title"
      >
        <h3 id="task-tags-title" className="text-lg font-semibold text-slate-900">
          Tags
        </h3>
        <p className="mt-1 truncate text-sm text-slate-600" title={(task.storyName ?? "").trim() || task.storyLink || task.id}>
          {(task.storyName ?? "").trim() || task.storyLink || task.id}
        </p>
        <div className="mt-3 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
          {(task.tags ?? []).map((tag) => (
            <span
              key={tag}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-yellow-200/90 bg-yellow-50 px-2 py-1 text-[13px] font-medium text-yellow-900 shadow-sm"
            >
              <span className="truncate">{tag}</span>
              <button
                type="button"
                className="shrink-0 text-slate-600 hover:text-red-700"
                aria-label={`Remove ${tag}`}
                title={`Remove the "${tag}" tag`}
                onClick={() =>
                  onPatch({
                    tags: (task.tags ?? []).filter((item) => item !== tag),
                  })
                }
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <div className="mt-4 flex gap-2">
          <input
            className="field-input min-w-0 flex-1 text-sm"
            placeholder="New tag"
            maxLength={48}
            value={draft}
            onChange={(event) => onDraftChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                const next = draft.trim();
                if (!next) return;
                const cur = task.tags ?? [];
                if (cur.includes(next) || cur.length >= 20) return;
                onPatch({ tags: [...cur, next] });
                onDraftChange("");
              }
            }}
          />
          <button
            type="button"
            className="btn-primary shrink-0 px-3 py-2 text-sm"
            title="Add the typed tag to this story"
            onClick={() => {
              const next = draft.trim();
              if (!next) return;
              const cur = task.tags ?? [];
              if (cur.includes(next) || cur.length >= 20) return;
              onPatch({ tags: [...cur, next] });
              onDraftChange("");
            }}
          >
            Add
          </button>
        </div>
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-sm"
            title="Close the tags window"
            onClick={() => {
              onClose();
            }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * A story's todo list: one line per item; editors can change it.
 * @param draft - Text being edited (kept by the table).
 */
export function StoryTodoDialog({ task, draft, isEditor, onDraftChange, onSave, onClose }: {
  task: Task;
  draft: string;
  isEditor: boolean;
  onDraftChange: (value: string) => void;
  onSave: () => void;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[55] flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 pt-[min(10vh,5rem)]"
      onClick={() => onClose()}
      role="presentation"
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-todo-title"
      >
        <h3 id="task-todo-title" className="text-lg font-semibold text-slate-900">
          Todo
        </h3>
        <p className="mt-1 truncate text-sm text-slate-600" title={(task.storyName ?? "").trim() || task.storyLink || task.id}>
          {(task.storyName ?? "").trim() || task.storyLink || task.id}
        </p>
        {splitTodoLines(draft).length > 0 ? (
          <ul className="mt-4 max-h-48 list-inside list-disc space-y-1 overflow-y-auto text-sm text-slate-800">
            {splitTodoLines(draft).map((line, index) => (
              <li key={`${index}-${line.slice(0, 24)}`} className="pl-0.5">
                {line}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-slate-500">No todo items yet. {isEditor ? "Add lines below (one per item)." : ""}</p>
        )}
        {isEditor ? (
          <label className="mt-4 block space-y-1">
            <span className="text-[13px] font-medium text-slate-600">Edit (one line per point)</span>
            <textarea
              className="field-input min-h-[9rem] w-full resize-y font-mono text-sm"
              placeholder={"e.g.\nAPI contract\nQA sign-off"}
              value={draft}
              onChange={(event) => onDraftChange(event.target.value)}
            />
          </label>
        ) : null}
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-sm"
            title={isEditor ? "Close without saving todo changes" : "Close the todo list"}
            onClick={() => onClose()}
          >
            {isEditor ? "Cancel" : "Close"}
          </button>
          {isEditor ? (
            <button
              type="button"
              className="btn-primary px-3 py-1.5 text-sm"
              title="Save the todo list"
              onClick={onSave}
            >
              Save
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * Confirm removing a story from the planner.
 * @param label - Story name, link or id.
 */
export function DeleteStoryDialog({ label, onCancel, onConfirm }: {
  label: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4"
      onClick={() => onCancel()}
      role="presentation"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-task-title"
      >
        <h3 id="delete-task-title" className="text-lg font-semibold text-slate-900">
          Remove task?
        </h3>
        <p className="mt-2 text-sm text-slate-600">
          {`This will remove the task “${label}” from the planner. This cannot be undone.`}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-sm"
            title="Keep the task"
            onClick={() => onCancel()}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-danger px-3 py-1.5 text-sm"
            title="Remove this task from the planner (cannot be undone)"
            onClick={onConfirm}
          >
            Remove Task
          </button>
        </div>
      </div>
    </div>
  );
}
