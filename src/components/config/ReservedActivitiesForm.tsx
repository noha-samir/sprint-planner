"use client";

/**
 * Squad → Sprint: the reserved activities every squad shares (meetings and recurring work taken from each
 * person's sprint hours before story work). Everyone sees them; a super admin edits.
 */
import { useMemo, useState } from "react";
import {
  ACTIVITY_GROUP_LABELS,
  ACTIVITY_GROUPS,
  ACTIVITY_PER,
  ACTIVITY_TRACK_LABELS,
  ACTIVITY_TRACKS,
  ACTIVITY_WHEN,
  ACTIVITY_WHEN_LABELS,
  CAPACITY_LEVEL_LABELS,
  CAPACITY_LEVELS,
  activityIdFromName,
  reservedActivitiesErrors,
  type ActivityPer,
  type CapacityLevel,
  type ReservedActivity,
} from "@/lib/capacity/activities";
import { reservedHoursPerLevel, type CapacitySprint } from "@/lib/capacity/capacity";
import { saveReservedActivities, useCapacitySettingsState } from "@/lib/capacity/capacitySettingsClient";
import { MessageToast } from "@/components/layout/FloatingToast";

const PER_SHORT: Record<ActivityPer, string> = { sprint: "h / sprint", workingDay: "h / day", teamMember: "h / member" };

const same = (a: readonly ReservedActivity[], b: readonly ReservedActivity[]) => JSON.stringify(a) === JSON.stringify(b);

const formatHours = (hours: number) => `${Number.isInteger(hours) ? hours : hours.toFixed(2)} h`;

/** A normal sprint of `days` working days, planning on the first one (for the per-level totals). */
const normalSprint = (days: number, hoursPerDay: number): CapacitySprint => {
  const workingDays = Array.from({ length: days }, (_, index) => `day-${String(index + 1).padStart(2, "0")}`);
  return { workingDays, planningDay: workingDays[0] ?? "", hoursPerDay };
};

/**
 * Reserved activities editor.
 * @param normalWorkingDays - Working days of a normal sprint (shared sprint rule), for the totals.
 * @param hoursPerDay - Working hours per day (shared sprint rule).
 */
export function ReservedActivitiesForm({
  canEdit,
  normalWorkingDays,
  hoursPerDay,
}: {
  canEdit: boolean;
  normalWorkingDays: number;
  hoursPerDay: number;
}) {
  const { settings, error: loadError } = useCapacitySettingsState();
  /** Unsaved edits; null shows the saved list. */
  const [edits, setEdits] = useState<ReservedActivity[] | null>(null);
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const saved = settings?.reservedActivities ?? null;
  const draft = edits ?? saved;
  const dirty = Boolean(draft && saved && !same(draft, saved));
  const problems = draft ? reservedActivitiesErrors(draft) : [];

  const totals = useMemo(() => {
    if (!draft) return null;
    const sprint = normalSprint(normalWorkingDays, hoursPerDay);
    const base = reservedHoursPerLevel(draft, sprint, 0);
    const withOne = reservedHoursPerLevel(draft, sprint, 1);
    return CAPACITY_LEVELS.map((level) => ({
      level,
      hours: base[level],
      perMember: Math.round((withOne[level] - base[level]) * 100) / 100,
      available: normalWorkingDays * hoursPerDay,
    }));
  }, [draft, normalWorkingDays, hoursPerDay]);

  const update = (id: string, patch: Partial<ReservedActivity>) => {
    if (!draft) return;
    setEdits(draft.map((activity) => (activity.id === id ? { ...activity, ...patch } : activity)));
  };

  const updateLevel = (activity: ReservedActivity, level: CapacityLevel, patch: { hours?: string; per?: ActivityPer }) => {
    const current = activity.hours[level];
    let next = current;
    if (patch.hours !== undefined) {
      const value = patch.hours.trim();
      next = value === "" ? null : { hours: Number(value), per: current?.per ?? "sprint" };
    }
    if (patch.per && next) next = { ...next, per: patch.per };
    update(activity.id, { hours: { ...activity.hours, [level]: next } });
  };

  const move = (index: number, by: -1 | 1) => {
    if (!draft) return;
    const target = index + by;
    if (target < 0 || target >= draft.length) return;
    const next = [...draft];
    [next[index], next[target]] = [next[target], next[index]];
    setEdits(next);
  };

  const remove = (id: string) => {
    if (!draft) return;
    setEdits(draft.filter((activity) => activity.id !== id));
  };

  const add = () => {
    const name = newName.trim();
    if (!draft || !name) return;
    const id = activityIdFromName(name, draft.map((activity) => activity.id));
    const empty = Object.fromEntries(CAPACITY_LEVELS.map((level) => [level, null])) as ReservedActivity["hours"];
    setEdits([...draft, { id, name, group: "team", appliesTo: "all", when: "spread", notes: "", hours: empty }]);
    setNewName("");
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setMessage(null);
    const error = await saveReservedActivities(draft);
    if (!error) setEdits(null);
    setSaving(false);
    setMessage(error ? { tone: "error", text: error } : { tone: "success", text: "Saved. Every squad uses these activities." });
  };

  return (
    <section className="squad-panel space-y-4 p-4" aria-labelledby="reserved-activities-title">
      <div>
        <h3 id="reserved-activities-title" className="text-sm font-semibold text-slate-900">
          Reserved activities (all squads)
        </h3>
        <p className="text-[13px] text-slate-500">
          {canEdit
            ? "Hours each level spends on meetings and recurring work, taken from the sprint before story work. Leave a level empty when it does not take part. Per day = every working day except the planning day; per member = for each leveled team member (EM 1-1s)."
            : "Set by a super admin. These hours come out of each person's sprint before story work."}
        </p>
      </div>
      {loadError ? <p className="text-sm text-rose-700">{loadError}</p> : null}

      {totals ? (
        <div className="grid gap-2 sm:grid-cols-4" aria-label="Reserved hours per level">
          {totals.map((row) => (
            <div key={row.level} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="text-[12px] font-medium text-slate-500">{CAPACITY_LEVEL_LABELS[row.level]}</p>
              <p className="text-base font-semibold text-slate-900">
                {formatHours(row.hours)}
                {row.perMember > 0 ? (
                  <span className="text-[12px] font-normal text-slate-500"> + {formatHours(row.perMember)} × members</span>
                ) : null}
              </p>
              <p className="text-[12px] text-slate-500">
                of {row.available} h in a {normalWorkingDays}-day sprint (all-track activities)
              </p>
            </div>
          ))}
        </div>
      ) : null}

      {draft ? (
        <div className="overflow-x-auto">
          <table className="min-w-[1100px] text-left text-[13px]">
            <thead className="text-[12px] text-slate-500">
              <tr>
                <th className="px-1 py-1 font-medium">Activity</th>
                <th className="px-1 py-1 font-medium">Group</th>
                <th className="px-1 py-1 font-medium">Applies to</th>
                <th className="px-1 py-1 font-medium">When</th>
                {CAPACITY_LEVELS.map((level) => (
                  <th key={level} className="px-1 py-1 font-medium">
                    {CAPACITY_LEVEL_LABELS[level]}
                  </th>
                ))}
                <th className="px-1 py-1 font-medium">Notes</th>
                {canEdit ? <th className="px-1 py-1 font-medium" aria-label="Order and remove" /> : null}
              </tr>
            </thead>
            <tbody>
              {draft.map((activity, index) => (
                <tr key={activity.id} className="border-t border-slate-100 align-top">
                  <td className="px-1 py-1">
                    <input
                      className="field-input w-44"
                      aria-label={`Name of ${activity.name || "activity"}`}
                      disabled={!canEdit}
                      maxLength={80}
                      value={activity.name}
                      onChange={(event) => update(activity.id, { name: event.target.value })}
                    />
                  </td>
                  <td className="px-1 py-1">
                    <select
                      className="field-input w-36"
                      aria-label={`Group of ${activity.name}`}
                      disabled={!canEdit}
                      value={activity.group}
                      onChange={(event) => update(activity.id, { group: event.target.value as ReservedActivity["group"] })}
                    >
                      {ACTIVITY_GROUPS.map((group) => (
                        <option key={group} value={group}>
                          {ACTIVITY_GROUP_LABELS[group]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-1 py-1">
                    <select
                      className="field-input w-24"
                      aria-label={`${activity.name} applies to`}
                      disabled={!canEdit}
                      value={activity.appliesTo}
                      onChange={(event) =>
                        update(activity.id, { appliesTo: event.target.value as ReservedActivity["appliesTo"] })
                      }
                    >
                      {ACTIVITY_TRACKS.map((track) => (
                        <option key={track} value={track}>
                          {ACTIVITY_TRACK_LABELS[track]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-1 py-1">
                    <select
                      className="field-input w-48"
                      aria-label={`When ${activity.name} happens`}
                      disabled={!canEdit}
                      value={activity.when}
                      onChange={(event) => update(activity.id, { when: event.target.value as ReservedActivity["when"] })}
                    >
                      {ACTIVITY_WHEN.map((when) => (
                        <option key={when} value={when}>
                          {ACTIVITY_WHEN_LABELS[when]}
                        </option>
                      ))}
                    </select>
                  </td>
                  {CAPACITY_LEVELS.map((level) => {
                    const cell = activity.hours[level];
                    return (
                      <td key={level} className="px-1 py-1">
                        <div className="flex flex-col gap-1">
                          <input
                            type="number"
                            min={0}
                            max={200}
                            step="any"
                            className="field-input w-24"
                            aria-label={`${activity.name}: ${CAPACITY_LEVEL_LABELS[level]} hours`}
                            placeholder="—"
                            disabled={!canEdit}
                            value={cell ? cell.hours : ""}
                            onChange={(event) => updateLevel(activity, level, { hours: event.target.value })}
                          />
                          <select
                            className="field-input w-24 text-[12px]"
                            aria-label={`${activity.name}: ${CAPACITY_LEVEL_LABELS[level]} hours counted`}
                            disabled={!canEdit || !cell}
                            value={cell?.per ?? "sprint"}
                            onChange={(event) => updateLevel(activity, level, { per: event.target.value as ActivityPer })}
                          >
                            {ACTIVITY_PER.map((per) => (
                              <option key={per} value={per}>
                                {PER_SHORT[per]}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                    );
                  })}
                  <td className="px-1 py-1">
                    <input
                      className="field-input w-56"
                      aria-label={`Notes for ${activity.name}`}
                      disabled={!canEdit}
                      maxLength={300}
                      value={activity.notes}
                      onChange={(event) => update(activity.id, { notes: event.target.value })}
                    />
                  </td>
                  {canEdit ? (
                    <td className="px-1 py-1">
                      <div className="flex gap-1">
                        <button
                          type="button"
                          className="btn-secondary px-2 py-1 text-[12px]"
                          aria-label={`Move ${activity.name} up`}
                          disabled={index === 0}
                          onClick={() => move(index, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="btn-secondary px-2 py-1 text-[12px]"
                          aria-label={`Move ${activity.name} down`}
                          disabled={index === draft.length - 1}
                          onClick={() => move(index, 1)}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="btn-secondary px-2 py-1 text-[12px]"
                          aria-label={`Remove ${activity.name}`}
                          onClick={() => remove(activity.id)}
                        >
                          Remove
                        </button>
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
          {draft.length === 0 ? <p className="py-2 text-sm text-slate-500">No reserved activities yet.</p> : null}
        </div>
      ) : loadError ? null : (
        <p className="text-sm text-slate-500">Loading…</p>
      )}

      {canEdit && draft ? (
        <div className="flex max-w-xl items-center gap-3">
          <input
            className="field-input flex-1"
            placeholder="New activity name"
            aria-label="New activity name"
            maxLength={80}
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") add();
            }}
          />
          <button type="button" className="btn-secondary" disabled={!newName.trim()} onClick={add}>
            Add activity
          </button>
        </div>
      ) : null}
      {dirty && problems.length > 0 ? <p className="text-sm text-rose-700">{problems.join(" ")}</p> : null}
      {canEdit ? (
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="btn-primary disabled:opacity-50"
            disabled={!dirty || saving || problems.length > 0}
            onClick={() => void save()}
          >
            Save reserved activities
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
    </section>
  );
}
