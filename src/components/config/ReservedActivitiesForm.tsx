"use client";

/**
 * Squad → Sprint settings: the reserved activities every squad shares (meetings and recurring work taken from each
 * person's sprint hours before story work). Everyone sees them; a super admin edits.
 */
import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import {
  ACTIVITY_GROUP_LABELS,
  ACTIVITY_MAX_DAY,
  ACTIVITY_WHEN_GROUP_TITLES,
  ACTIVITY_GROUPS,
  ACTIVITY_PER,
  ACTIVITY_TRACK_LABELS,
  ACTIVITY_WHEN,
  ACTIVITY_WHEN_LABELS,
  CAPACITY_LEVEL_LABELS,
  CAPACITY_LEVELS,
  PERSON_TRACKS,
  activityIdFromName,
  activityTracksLabel,
  reservedActivitiesErrors,
  sortActivitiesByWhen,
  type ActivityPer,
  type ActivityWhen,
  type CapacityLevel,
  type PersonTrack,
  type ReservedActivity,
} from "@/lib/capacity/activities";
import { reservedHoursPerLevel, type CapacitySprint } from "@/lib/capacity/capacity";
import { saveReservedActivities, useCapacitySettingsState } from "@/lib/capacity/capacitySettingsClient";
import { MessageToast } from "@/components/layout/FloatingToast";
import { SettingsSection } from "@/components/config/SettingsSection";

const PER_SHORT: Record<ActivityPer, string> = { sprint: "h / sprint", workingDay: "h / day", teamMember: "h / member" };

const same = (a: readonly ReservedActivity[], b: readonly ReservedActivity[]) => JSON.stringify(a) === JSON.stringify(b);

const formatHours = (hours: number) => `${Number.isInteger(hours) ? hours : hours.toFixed(2)} h`;

/** Hours under one hour in minutes ("30 min"), for short daily items such as a break. */
const minutesHint = (hours: number) => (hours > 0 && hours < 1 ? `${Math.round(hours * 60)} min` : null);

/** What each "When" choice means, shown under the dropdown. */
const WHEN_HINTS: Record<ActivityWhen, string> = {
  lastDay: "All of it on the sprint's last working day.",
  planningDay: "All of it on the planning day.",
  oneDay: "All of it on the day you pick (day 1 = first working day).",
  personDay:
    "On each person's 1-1 day, which the squad's EM picks on the Capacity page (default: the last working day of the " +
    "sprint's first week). Per-team-member hours fall on each member's day.",
  dailyExceptPlanning: "A share on every working day except the planning day.",
  spread: "Shared evenly over the working days except the planning day.",
};

/** Small toggle button used for tracks and days. */
const chipClass = (on: boolean) =>
  `rounded-md border px-1.5 py-0.5 text-[12px] font-medium disabled:cursor-not-allowed ${
    on
      ? "border-blue-500 bg-blue-600 text-white"
      : "border-slate-300 bg-white text-slate-700 hover:border-blue-400 hover:bg-blue-50 disabled:hover:bg-white"
  }`;

/** The tracks after turning one on or off; all four on means everyone (empty list). */
const toggleTrack = (tracks: readonly PersonTrack[], track: PersonTrack): PersonTrack[] => {
  const next = tracks.includes(track) ? tracks.filter((item) => item !== track) : [...tracks, track];
  const ordered = PERSON_TRACKS.filter((item) => next.includes(item));
  return ordered.length === PERSON_TRACKS.length ? [] : ordered;
};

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

  /** The list as shown: grouped by when (last day, planning day, one day, daily, spread). */
  const shown = useMemo(() => (draft ? sortActivitiesByWhen(draft) : []), [draft]);

  /** Moves an activity up or down among the activities with the same "When". */
  const move = (activity: ReservedActivity, by: -1 | 1) => {
    if (!draft) return;
    const siblings = shown.filter((item) => item.when === activity.when);
    const neighbour = siblings[siblings.indexOf(activity) + by];
    if (!neighbour) return;
    const from = draft.indexOf(activity);
    const to = draft.indexOf(neighbour);
    const next = [...draft];
    [next[from], next[to]] = [next[to], next[from]];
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
    setEdits([...draft, { id, name, group: "team", tracks: [], when: "spread", notes: "", hours: empty }]);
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
    <SettingsSection
      id="reserved-activities"
      icon="⏳"
      title="Reserved activities"
      scope="all"
      canEdit={canEdit}
      editNote="Set by a super admin."
      dirty={dirty}
      summary={
        draft && totals
          ? `${draft.length} activities · ${totals
              .filter((row) => row.level !== "seniorEngineeringManager")
              .map((row) => `${CAPACITY_LEVEL_LABELS[row.level]} ${formatHours(row.hours)}`)
              .join(" · ")} in a ${normalWorkingDays}-day sprint`
          : "Loading…"
      }
    >
      <p className="text-[13px] text-slate-600">
        Hours each level spends on meetings and recurring work, taken from the sprint before story work, grouped by when
        they happen. Leave a level empty when it does not take part. Per day = every working day except the planning day
        (0.5 h = 30 min); per member = for each leveled team member (EM 1-1s).
      </p>
      {loadError ? <p className="text-sm text-rose-700">{loadError}</p> : null}

      {totals ? (
        <div className="grid gap-2 sm:grid-cols-4" aria-label="Reserved hours per level">
          {totals.map((row) => (
            <div key={row.level} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="text-[12px] font-medium text-slate-500">{CAPACITY_LEVEL_LABELS[row.level]}</p>
              <p className="text-base font-semibold text-slate-900">
                {formatHours(row.hours)}
                {row.perMember > 0 ? (
                  <span className="text-[12px] font-normal text-slate-500">
                    {" "}
                    + {formatHours(row.perMember)} × members
                  </span>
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
        <div
          className="max-h-[65vh] overflow-auto rounded-lg border border-slate-200"
          role="region"
          aria-label="Reserved activities list"
          tabIndex={0}
        >
          <table className="min-w-[1100px] text-left text-[13px]">
            <thead className="sticky top-0 z-10 bg-slate-100 text-[12px] text-slate-600 shadow-[0_1px_0_0_var(--color-slate-300)]">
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
              {shown.map((activity, index) => {
                const siblings = shown.filter((item) => item.when === activity.when);
                const position = siblings.indexOf(activity);
                const newGroup = index === 0 || shown[index - 1].when !== activity.when;
                return (
                  <Fragment key={activity.id}>
                    {newGroup ? (
                      <tr className={`when-tone-head when-tone-${activity.when} border-t-2 border-slate-200`}>
                        <th
                          scope="rowgroup"
                          colSpan={4 + CAPACITY_LEVELS.length + 1 + (canEdit ? 1 : 0)}
                          className="px-3 py-1.5 text-left text-[12px] font-semibold text-slate-800"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <span className="when-tone-dot" aria-hidden />
                            {ACTIVITY_WHEN_GROUP_TITLES[activity.when]}
                          </span>
                          {activity.when === "personDay" ? (
                            <Link href="/capacity#capacity-one-to-one-title" className="ml-2 font-semibold text-violet-800 hover:underline">
                              Pick each person&apos;s day on Capacity →
                            </Link>
                          ) : null}
                          <span className="ml-2 font-normal text-slate-600">
                            {siblings.length} {siblings.length === 1 ? "activity" : "activities"} ·{" "}
                            {WHEN_HINTS[activity.when]}
                          </span>
                        </th>
                      </tr>
                    ) : null}
                    <tr className={`when-tone-row when-tone-${activity.when} border-t border-slate-100 align-top`}>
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
                          onChange={(event) =>
                            update(activity.id, { group: event.target.value as ReservedActivity["group"] })
                          }
                        >
                          {ACTIVITY_GROUPS.map((group) => (
                            <option key={group} value={group}>
                              {ACTIVITY_GROUP_LABELS[group]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-1 py-1">
                        <div
                          className="flex w-40 flex-wrap gap-1"
                          role="group"
                          aria-label={`${activity.name} applies to`}
                          title={`Applies to: ${activityTracksLabel(activity.tracks)}`}
                        >
                          <button
                            type="button"
                            className={chipClass(activity.tracks.length === 0)}
                            aria-pressed={activity.tracks.length === 0}
                            disabled={!canEdit}
                            onClick={() => update(activity.id, { tracks: [] })}
                          >
                            {ACTIVITY_TRACK_LABELS.all}
                          </button>
                          {PERSON_TRACKS.map((track) => (
                            <button
                              key={track}
                              type="button"
                              className={chipClass(activity.tracks.includes(track))}
                              aria-pressed={activity.tracks.includes(track)}
                              disabled={!canEdit}
                              onClick={() => update(activity.id, { tracks: toggleTrack(activity.tracks, track) })}
                            >
                              {ACTIVITY_TRACK_LABELS[track]}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="px-1 py-1">
                        <div className="flex w-56 flex-col gap-1">
                          <select
                            className="field-input w-full"
                            aria-label={`When ${activity.name} happens`}
                            disabled={!canEdit}
                            value={activity.when}
                            onChange={(event) => {
                              const when = event.target.value as ActivityWhen;
                              update(
                                activity.id,
                                when === "oneDay" ? { when, day: activity.day ?? 1 } : { when, day: undefined },
                              );
                            }}
                          >
                            {ACTIVITY_WHEN.map((when) => (
                              <option key={when} value={when}>
                                {ACTIVITY_WHEN_LABELS[when]}
                              </option>
                            ))}
                          </select>
                          {activity.when === "oneDay" ? (
                            <div className="space-y-0.5">
                              <div
                                className="flex flex-wrap gap-1"
                                role="group"
                                aria-label={`Day of the sprint for ${activity.name}`}
                              >
                                {Array.from({ length: Math.min(normalWorkingDays, ACTIVITY_MAX_DAY) }, (_, index) => {
                                  const day = index + 1;
                                  const chosen = Math.min(activity.day ?? 1, normalWorkingDays) === day;
                                  const note = day === 1 ? " (planning day)" : day === normalWorkingDays ? " (last day)" : "";
                                  return (
                                    <button
                                      key={day}
                                      type="button"
                                      className={`${chipClass(chosen)} min-w-6 px-1 tabular-nums`}
                                      aria-pressed={chosen}
                                      aria-label={`Day ${day}${note}`}
                                      title={`Working day ${day} of ${normalWorkingDays}${note}`}
                                      disabled={!canEdit}
                                      onClick={() => update(activity.id, { day })}
                                    >
                                      {day}
                                    </button>
                                  );
                                })}
                              </div>
                              <p className="text-[11px] text-slate-500">
                                Working day {Math.min(activity.day ?? 1, normalWorkingDays)} of {normalWorkingDays}
                                {(activity.day ?? 1) === 1 ? " · the planning day" : ""}
                                {(activity.day ?? 1) >= normalWorkingDays ? " · the last day" : ""}
                              </p>
                            </div>
                          ) : null}
                        </div>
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
                                onChange={(event) =>
                                  updateLevel(activity, level, { per: event.target.value as ActivityPer })
                                }
                              >
                                {ACTIVITY_PER.map((per) => (
                                  <option key={per} value={per}>
                                    {PER_SHORT[per]}
                                  </option>
                                ))}
                              </select>
                              {cell && minutesHint(cell.hours) ? (
                                <span className="text-[11px] text-slate-500">
                                  = {minutesHint(cell.hours)}
                                  {cell.per === "workingDay" ? " a day" : cell.per === "teamMember" ? " a member" : ""}
                                </span>
                              ) : null}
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
                              disabled={position === 0}
                              onClick={() => move(activity, -1)}
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              className="btn-secondary px-2 py-1 text-[12px]"
                              aria-label={`Move ${activity.name} down`}
                              disabled={position === siblings.length - 1}
                              onClick={() => move(activity, 1)}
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
                  </Fragment>
                );
              })}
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
    </SettingsSection>
  );
}
