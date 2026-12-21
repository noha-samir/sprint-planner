"use client";

/**
 * Squad → Sprint settings: the story statuses every squad shares. Names must match the Jira workflow; each status follows
 * the rules of a built-in status. Everyone sees the list; a super admin edits it.
 */
import { useState } from "react";
import { storyStatusesErrors, type StoryStatusEdit } from "@/lib/settings/boardSettings";
import { saveBoardSettings, useBoardSettingsState } from "@/lib/settings/boardSettingsClient";
import { BUILT_IN_STORY_STATUSES, FIXED_STORY_STATUSES } from "@/lib/scheduler/taskStatus";
import { MessageToast } from "@/components/layout/FloatingToast";
import { SettingsSection } from "@/components/config/SettingsSection";

const isFixed = (row: StoryStatusEdit) => FIXED_STORY_STATUSES.includes(row.previousName ?? "");

/** Story statuses editor: rename, add, remove (when unused), reorder, and set each status's meaning. */
export function StoryStatusesForm({ canEdit }: { canEdit: boolean }) {
  const { settings, error: loadError } = useBoardSettingsState();
  /** Unsaved rows; null shows the saved list. */
  const [edits, setEdits] = useState<StoryStatusEdit[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const saved: StoryStatusEdit[] | null =
    settings?.storyStatuses.map((status) => ({ ...status, previousName: status.name })) ?? null;
  const rows = edits ?? saved;
  const dirty = edits !== null;
  const problems = rows ? storyStatusesErrors(rows) : [];

  const update = (index: number, patch: Partial<StoryStatusEdit>) => {
    if (!rows) return;
    setEdits(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };
  const move = (index: number, by: -1 | 1) => {
    if (!rows) return;
    const target = index + by;
    if (target < 0 || target >= rows.length) return;
    const next = [...rows];
    [next[index], next[target]] = [next[target], next[index]];
    setEdits(next);
  };
  const remove = (index: number) => {
    if (!rows) return;
    setEdits(rows.filter((_, i) => i !== index));
  };
  const add = () => {
    if (!rows) return;
    setEdits([
      ...rows,
      { name: "", behavesLike: "In Progress", hiddenByDefault: false, excludedFromSchedule: false, previousName: null },
    ]);
  };

  const save = async () => {
    if (!rows) return;
    setSaving(true);
    setMessage(null);
    const { error, storiesRenamed } = await saveBoardSettings({ storyStatuses: rows });
    if (!error) setEdits(null);
    setSaving(false);
    setMessage(
      error
        ? { tone: "error", text: error }
        : {
            tone: "success",
            text: `Saved.${storiesRenamed > 0 ? ` ${storiesRenamed} ${storiesRenamed === 1 ? "story was" : "stories were"} renamed.` : ""} Other open boards use the new list after a reload.`,
          },
    );
  };

  return (
    <SettingsSection
      id="story-statuses"
      icon="🏷️"
      title="Story statuses"
      scope="all"
      canEdit={canEdit}
      editNote="Set by a super admin."
      dirty={dirty}
      summary={rows ? `${rows.length} statuses, in board order` : "Loading…"}
    >
      <p className="text-[13px] text-slate-600">
        Names must match your Jira workflow. Each status follows the rules of the planner status it behaves like (phase,
        release dates, Jira steps). Renaming a status renames it on every story. A status still used by stories cannot be
        removed. To Do and Discoped keep their names.
      </p>
      {loadError ? <p className="text-sm text-rose-700">{loadError}</p> : null}
      {rows ? (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="text-sm">
            <thead className="bg-slate-100">
              <tr className="text-left text-[12px] text-slate-600">
                <th className="px-2 py-1 font-medium">Name (as in Jira)</th>
                <th className="px-2 py-1 font-medium">Behaves like</th>
                <th className="px-2 py-1 font-medium">Hidden by default</th>
                <th className="px-2 py-1 font-medium">Not scheduled</th>
                {canEdit ? <th className="px-2 py-1" /> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                const fixed = isFixed(row);
                return (
                  <tr key={`${row.previousName ?? "new"}-${index}`}>
                    <td className="px-2 py-1">
                      <input
                        className="field-input"
                        aria-label={`Status name ${index + 1}`}
                        disabled={!canEdit || fixed}
                        maxLength={60}
                        value={row.name}
                        onChange={(event) => update(index, { name: event.target.value })}
                      />
                      {row.previousName && row.name.trim() !== row.previousName ? (
                        <p className="text-[12px] text-amber-700">Renames “{row.previousName}” on every story</p>
                      ) : null}
                    </td>
                    <td className="px-2 py-1">
                      <select
                        className="field-input"
                        aria-label={`Behaves like, status ${index + 1}`}
                        disabled={!canEdit || fixed}
                        value={row.behavesLike}
                        onChange={(event) => update(index, { behavesLike: event.target.value })}
                      >
                        {BUILT_IN_STORY_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-1 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Hidden by default, status ${index + 1}`}
                        disabled={!canEdit}
                        checked={row.hiddenByDefault}
                        onChange={(event) => update(index, { hiddenByDefault: event.target.checked })}
                      />
                    </td>
                    <td className="px-2 py-1 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Not scheduled, status ${index + 1}`}
                        disabled={!canEdit || fixed}
                        checked={row.excludedFromSchedule}
                        onChange={(event) => update(index, { excludedFromSchedule: event.target.checked })}
                      />
                    </td>
                    {canEdit ? (
                      <td className="flex gap-1 px-2 py-1">
                        <button type="button" className="btn-secondary px-2 py-1 text-[13px]" aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)}>
                          ↑
                        </button>
                        <button
                          type="button"
                          className="btn-secondary px-2 py-1 text-[13px]"
                          aria-label="Move down"
                          disabled={index === rows.length - 1}
                          onClick={() => move(index, 1)}
                        >
                          ↓
                        </button>
                        {!fixed ? (
                          <button type="button" className="btn-secondary px-2 py-1 text-[13px]" onClick={() => remove(index)}>
                            Remove
                          </button>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {dirty && problems.length > 0 ? <p className="pt-2 text-sm text-rose-700">{problems.join(" ")}</p> : null}
        </div>
      ) : loadError ? null : (
        <p className="text-sm text-slate-500">Loading…</p>
      )}
      {canEdit ? (
        <div className="flex items-center gap-3">
          <button type="button" className="btn-secondary" disabled={!rows || saving} onClick={add}>
            Add status
          </button>
          <button
            type="button"
            className="btn-primary disabled:opacity-50"
            disabled={!dirty || saving || problems.length > 0}
            onClick={() => void save()}
          >
            Save statuses
          </button>
          {dirty ? (
            <button type="button" className="btn-secondary" disabled={saving} onClick={() => setEdits(null)}>
              Discard
            </button>
          ) : null}
        </div>
      ) : null}
      {message ? (
        <MessageToast
          key={message.text}
          tone={message.tone === "error" ? "error" : "success"}
          text={message.text}
          onDismiss={() => setMessage(null)}
          autoHideMs={message.tone === "error" ? undefined : 4000}
        />
      ) : null}
    </SettingsSection>
  );
}
