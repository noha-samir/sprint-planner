"use client";

/**
 * Capacity page: each home person's 1-1 day. The squad's EM (or a super admin) picks a working day of the sprint
 * per person; it stays the same day number every sprint. No pick = the last working day of the sprint's first week.
 * Reserved activities set to "Each person's 1-1 day" fall on it (an EM's per-team-member hours on each member's day).
 */
import { useState } from "react";
import { format, parseISO } from "date-fns";
import { defaultOneToOneDay, type CapacitySprint } from "@/lib/capacity/capacity";
import type { HomeCapacityRow } from "@/lib/capacity/squadCapacity";
import { refreshSquadPeople } from "@/lib/planner/squadPeopleClient";

const dayLabel = (value: string) => {
  const parsed = parseISO(value);
  return Number.isNaN(parsed.getTime()) ? value : format(parsed, "EEE d MMM");
};

/** "Thu 17 Dec" for a chosen day number (a day past the sprint end falls on the last day). */
const chosenDayLabel = (sprint: CapacitySprint, day: number) =>
  dayLabel(sprint.workingDays[Math.min(day, sprint.workingDays.length) - 1] ?? "");

/** The 1-1 day of each leveled home person, with a picker for the squad's EM or a super admin. */
export function OneToOneDaysPanel({
  rows,
  sprint,
  activityNames,
  canEdit,
  squadId,
}: {
  rows: readonly HomeCapacityRow[];
  sprint: CapacitySprint;
  /** Reserved activities that fall on the 1-1 day. */
  activityNames: readonly string[];
  canEdit: boolean;
  squadId: string | null;
}) {
  const [saving, setSaving] = useState<Record<string, number | null>>({});
  const [error, setError] = useState<string | null>(null);
  const people = rows.filter((row) => row.level);
  const defaultDay = defaultOneToOneDay(sprint);
  const defaultText = defaultDay ? dayLabel(defaultDay) : "none (no working days)";
  const noTask = new Set(sprint.noTaskDays ?? [sprint.planningDay]);

  const save = async (row: HomeCapacityRow, day: number | null) => {
    if (!squadId) return;
    setError(null);
    setSaving((current) => ({ ...current, [row.accountId]: day }));
    try {
      const response = await fetch("/api/people/one-to-one-day", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "x-squad-id": squadId },
        body: JSON.stringify({ accountId: row.accountId, day }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        setError(`${row.name}: ${payload.error ?? "Could not save the 1-1 day."}`);
        return;
      }
      await refreshSquadPeople(squadId, true);
    } finally {
      setSaving((current) => {
        const next = { ...current };
        delete next[row.accountId];
        return next;
      });
    }
  };

  return (
    <section className="squad-panel p-4" aria-labelledby="capacity-one-to-one-title">
      <h2 id="capacity-one-to-one-title" className="text-sm font-semibold text-slate-900">
        1-1 days
      </h2>
      <p className="mb-2 text-[12px] text-slate-500">
        {activityNames.join(", ")} {activityNames.length === 1 ? "falls" : "fall"} on each person&apos;s 1-1 day, and the
        EM&apos;s time for it on each team member&apos;s day. {canEdit ? "Pick a day per person" : "The squad's EM picks it"};
        it stays the same day number every sprint. Default: the last working day of the first week ({defaultText}).
      </p>
      {error ? (
        <p className="mb-2 text-[12px] text-rose-700" role="alert">
          {error}
        </p>
      ) : null}
      {people.length === 0 ? (
        <p className="text-sm text-slate-500">Nobody with a level yet.</p>
      ) : (
        <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {people.map((row) => {
            const pending = row.accountId in saving;
            const day = pending ? saving[row.accountId] : row.oneToOneDay;
            const pastEnd = day !== null && day > sprint.workingDays.length;
            return (
              <li
                key={row.accountId}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-[13px]"
              >
                <span className="min-w-0 truncate font-medium text-slate-900">{row.name}</span>
                {canEdit ? (
                  <select
                    className="field-input w-auto py-0.5 text-[12px]"
                    aria-label={`1-1 day of ${row.name}`}
                    disabled={pending || sprint.workingDays.length === 0}
                    value={day ?? ""}
                    onChange={(event) => void save(row, event.target.value ? Number(event.target.value) : null)}
                  >
                    <option value="">Default · {defaultText}</option>
                    {sprint.workingDays.map((date, index) => (
                      <option key={date} value={index + 1}>
                        Day {index + 1} · {dayLabel(date)}
                        {noTask.has(date) ? " (planning)" : ""}
                      </option>
                    ))}
                    {pastEnd ? (
                      <option value={day ?? ""}>
                        Day {day} · past this sprint, so {chosenDayLabel(sprint, day ?? 1)}
                      </option>
                    ) : null}
                  </select>
                ) : (
                  <span className="shrink-0 text-slate-700">
                    {day ? `Day ${day} · ${chosenDayLabel(sprint, day)}` : `${defaultText} (default)`}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
