"use client";

/**
 * J-1: before a Push, asks for the hours Jira needs for the status changes and has empty, per story and sub-task.
 * "Push with these hours" sends what was typed (blank boxes are left out); "Push without hours" pushes everything
 * else and Jira's refused status changes are reported; Cancel pushes nothing.
 */
import { useState } from "react";
import { jiraHoursFieldLabel, type TransitionHoursStory, type TransitionHoursValues } from "@/lib/settings/jiraHoursRules";

/** One story in the dialog, with its board name. */
export type TransitionHoursStoryView = TransitionHoursStory & { storyName: string };

/** What the person chose. `valuesByTask`: task id → issue key → field → hours. */
export type TransitionHoursChoice =
  | { action: "cancel" }
  | { action: "without" }
  | { action: "push"; valuesByTask: Record<string, TransitionHoursValues> };

type Props = {
  stories: TransitionHoursStoryView[];
  onChoose: (choice: TransitionHoursChoice) => void;
};

const inputKey = (taskId: string, issueKey: string, field: string) => `${taskId}|${issueKey}|${field}`;

/** Hours typed in the dialog, as numbers, per story; blank or invalid boxes are left out. */
const typedValues = (stories: TransitionHoursStoryView[], typed: Record<string, string>): Record<string, TransitionHoursValues> => {
  const result: Record<string, TransitionHoursValues> = {};
  for (const story of stories) {
    for (const ask of story.asks) {
      const text = typed[inputKey(story.taskId, ask.issueKey, ask.field)]?.trim() ?? "";
      const hours = Number(text);
      if (!text || !Number.isFinite(hours) || hours < 0) continue;
      const forStory = (result[story.taskId] ??= {});
      (forStory[ask.issueKey] ??= {})[ask.field] = hours;
    }
  }
  return result;
};

/**
 * The Push hours dialog.
 * @param stories - Stories with empty hours Jira needs (from POST /api/tracker/stories/hours-check).
 * @param onChoose - The person's answer.
 */
export function JiraTransitionHoursDialog({ stories, onChoose }: Props) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const filledCount = Object.values(typedValues(stories, typed)).reduce(
    (count, issues) => count + Object.values(issues).reduce((sum, fields) => sum + Object.keys(fields).length, 0),
    0,
  );

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 pt-[min(10vh,5rem)]"
      onClick={() => onChoose({ action: "cancel" })}
      role="presentation"
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="jira-hours-title"
      >
        <h3 id="jira-hours-title" className="text-lg font-semibold text-slate-900">
          Jira needs hours for these status changes
        </h3>
        <p className="mt-1 text-[13px] text-slate-600">
          Jira won&apos;t change these statuses while these hours are empty. Type the hours (0 is fine). A story&apos;s
          actual and review hours are the sum of its sub-tasks, so they are filled for you.
        </p>
        <div className="mt-3 max-h-[55vh] space-y-3 overflow-y-auto pr-1">
          {stories.map((story) => (
            <section key={story.taskId} className="rounded-xl border border-slate-200 p-3">
              <h4 className="text-sm font-semibold text-slate-900">
                {story.parentKey} · {story.storyName}
              </h4>
              {story.summedOnStory.length > 0 ? (
                <p className="mt-0.5 text-[12px] text-slate-500">
                  Story gets the sum of its sub-tasks: {story.summedOnStory.map(jiraHoursFieldLabel).join(", ")}.
                </p>
              ) : null}
              <div className="mt-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem] items-center gap-x-3 gap-y-1.5 text-[13px]">
                {story.asks.map((ask) => {
                  const key = inputKey(story.taskId, ask.issueKey, ask.field);
                  const label = `${ask.issueKey} · ${ask.issueLabel}`;
                  return (
                    <div key={key} className="contents">
                      <span className="truncate text-slate-800" title={label}>
                        {label}
                      </span>
                      <span className="text-slate-600">{jiraHoursFieldLabel(ask.field)}</span>
                      <input
                        type="number"
                        min={0}
                        step={0.25}
                        inputMode="decimal"
                        className="field-input w-full px-2 py-1 text-right"
                        aria-label={`${jiraHoursFieldLabel(ask.field)} for ${ask.issueKey}`}
                        placeholder="h"
                        value={typed[key] ?? ""}
                        onChange={(event) => setTyped((current) => ({ ...current, [key]: event.target.value }))}
                      />
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={() => onChoose({ action: "cancel" })}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-sm"
            title="Push everything else; Jira keeps the statuses it refuses and the result says why"
            onClick={() => onChoose({ action: "without" })}
          >
            Push without hours
          </button>
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-sm"
            disabled={filledCount === 0}
            onClick={() => onChoose({ action: "push", valuesByTask: typedValues(stories, typed) })}
          >
            Push with these hours
          </button>
        </div>
      </div>
    </div>
  );
}
