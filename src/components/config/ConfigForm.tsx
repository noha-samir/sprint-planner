"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { format, parseISO } from "date-fns";
import { sessionCapabilities } from "@/lib/access/control";
import { BoardSettingsForm } from "@/components/config/BoardSettingsForm";
import { StoryStatusesForm } from "@/components/config/StoryStatusesForm";
import { ReservedActivitiesForm } from "@/components/config/ReservedActivitiesForm";
import { PublicHolidays } from "@/components/config/PublicHolidays";
import { SprintWindowCalendar } from "@/components/config/SprintWindowCalendar";
import { flushPlannerStateToServer, reloadPlannerFromServer } from "@/lib/planner/flushPlannerState";
import { saveSharedSprintSettings, useSharedSprintSettings } from "@/lib/planner/sharedSprintSettingsClient";
import {
  dateKey,
  firstWorkingWeekday,
  lastWorkingWeekday,
  weekdayName,
  weekendDaysOf,
  getSprintSlotCalendarDays,
  getSprintWindowEnd,
  getSprintWorkingDayCountInWindow,
  totalWorkingHoursForSprint,
} from "@/lib/scheduler/calendar";
import {
  SPRINT_SETTINGS_DEFAULTS,
  type SharedSprintSettings,
  type SprintSettingsApplyMode,
} from "@/lib/scheduler/sharedSprintSettings";
import type { ReleaseStrategy } from "@/lib/scheduler/types";
import { usePlannerStore } from "@/store/usePlannerStore";

const RELEASE_OPTIONS: Array<{ value: ReleaseStrategy; label: string }> = [
  { value: "earliestStoriesFirst", label: "Earlier releases first (default)" },
  { value: "latestReleaseOnly", label: "Latest release only (legacy)" },
];

const sameSettings = (a: SharedSprintSettings, b: SharedSprintSettings) => JSON.stringify(a) === JSON.stringify(b);

/** Weekdays in the order a week is read here (Sunday first). */
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

/** "Friday and Saturday" style list of weekday names. */
const weekdayList = (days: readonly number[]) => {
  const names = [...days].sort((a, b) => a - b).map((day) => weekdayName(day));
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
};

const hourLabel = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

/**
 * Squad → Sprint. The open squad's current sprint (its EM starts and ends sprints from the Dashboard
 * and picks the release ordering), and the settings every squad shares (super admin edits them).
 */
export function ConfigForm() {
  const { data: session } = useSession();
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const capabilities = sessionCapabilities(session, activeSquadId);
  const canEditShared = Boolean(capabilities?.canManageUsers);
  const canEditSquadSprint = Boolean(capabilities?.canManageSprintLifecycle);
  const { config, updateConfig } = usePlannerStore();
  const { settings, error: loadError } = useSharedSprintSettings();

  /** Unsaved edits; null shows the saved settings. */
  const [edits, setEdits] = useState<SharedSprintSettings | null>(null);
  const draft = edits ?? settings;
  const setDraft = (next: SharedSprintSettings | null) => setEdits(next);
  const [askApply, setAskApply] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const workingDays = getSprintWorkingDayCountInWindow(config);
  const windowEnd = getSprintWindowEnd(config);
  const sprintDays = new Set(getSprintSlotCalendarDays(config).map((day) => dateKey(day)));
  const holidaysInSprint = [...config.extraHolidays].filter((day) => sprintDays.has(day)).sort();
  const dirty = Boolean(draft && settings && !sameSettings(draft, settings));

  const save = async (apply: SprintSettingsApplyMode) => {
    if (!draft) return;
    setSaving(true);
    setMessage(null);
    // Keep any unsaved board edits before the server changes the current sprints.
    if (apply === "now") await flushPlannerStateToServer(activeSquadId);
    const error = await saveSharedSprintSettings(draft, apply);
    if (!error) setEdits(null);
    if (!error && apply === "now") await reloadPlannerFromServer(activeSquadId);
    setSaving(false);
    setAskApply(false);
    setMessage(
      error
        ? { tone: "error", text: error }
        : {
            tone: "success",
            text:
              apply === "now"
                ? "Saved. Every squad's current sprint now uses these settings."
                : "Saved. Each squad gets these settings when its next sprint starts.",
          },
    );
  };

  const field = (
    key: "hoursPerDay" | "devHoursPerDay" | "workdayStartHour" | "sprintWorkingDays" | "releaseCutoffHour" | "nextDayReleaseHour",
    value: string,
  ) => setDraft(draft ? { ...draft, [key]: Math.trunc(Number(value)) || 0 } : null);

  const toggleWeekendDay = (day: number) => {
    if (!draft) return;
    const days = draft.weekendDays.includes(day)
      ? draft.weekendDays.filter((value) => value !== day)
      : [...draft.weekendDays, day].sort((a, b) => a - b);
    setDraft({ ...draft, weekendDays: days });
  };
  const draftWeekendValid = Boolean(draft && draft.weekendDays.length >= 1 && draft.weekendDays.length <= 5);
  const sprintWeekend = weekendDaysOf(config);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <section className="squad-panel space-y-2 p-4">
        <h3 className="text-sm font-semibold text-slate-900">This squad&apos;s sprint</h3>
        <p className="text-sm text-slate-700">
          Starts {format(parseISO(config.sprintStartDate), "d MMM yyyy")} · Ends {format(windowEnd, "d MMM yyyy")} ·{" "}
          {workingDays} working {workingDays === 1 ? "day" : "days"} · {totalWorkingHoursForSprint(config)}h ·{" "}
          {config.hoursPerDay}h a day from {config.workdayStartHour ?? 10}:00
        </p>
        <p className="text-sm text-slate-700">
          Weekend: {weekdayList(sprintWeekend)} · Release warning on {weekdayName(lastWorkingWeekday(config))} ·
          Planning day: {weekdayName(firstWorkingWeekday(config))} · Production after{" "}
          {hourLabel(config.releaseCutoffHour ?? 16)} moves to {hourLabel(config.nextDayReleaseHour ?? 10)} the next
          working day
        </p>
        <p className="text-sm text-slate-700">
          Holidays in this sprint:{" "}
          {holidaysInSprint.length === 0
            ? "None"
            : holidaysInSprint.map((day) => format(parseISO(day), "d MMM yyyy")).join(", ")}
        </p>
        <p className="text-[13px] text-slate-500">
          The squad&apos;s engineering manager starts and ends sprints from the Dashboard (New Sprint).
        </p>
        <label className="block max-w-md space-y-1 pt-1">
          <span className="text-sm font-medium text-slate-800">Release ordering (stories without PO priority)</span>
          <select
            disabled={!canEditSquadSprint}
            className="field-input"
            value={config.releaseStrategy ?? "earliestStoriesFirst"}
            onChange={(event) => updateConfig({ releaseStrategy: event.target.value as ReleaseStrategy })}
          >
            {RELEASE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </section>
      <SprintWindowCalendar />

      <section className="squad-panel space-y-4 p-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Shared sprint settings (all squads)</h3>
          <p className="text-[13px] text-slate-500">
            {canEditShared
              ? "Saving asks whether current sprints change now or from their next sprint."
              : "Set by a super admin. Each squad's sprint uses them from the sprint they start in."}
          </p>
        </div>
        {loadError ? <p className="text-sm text-rose-700">{loadError}</p> : null}
        {draft ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-sm font-medium text-slate-800">Hours per day</span>
                <input
                  type="number"
                  min={1}
                  max={24}
                  disabled={!canEditShared}
                  className="field-input"
                  value={draft.hoursPerDay}
                  onChange={(event) => field("hoursPerDay", event.target.value)}
                />
                <p className="text-[13px] text-slate-500">Includes breaks, meetings and stand-ups.</p>
              </label>
              <label className="block space-y-1">
                <span className="text-sm font-medium text-slate-800">Development hours per day</span>
                <input
                  type="number"
                  min={1}
                  max={draft.hoursPerDay}
                  disabled={!canEditShared}
                  className="field-input"
                  value={draft.devHoursPerDay}
                  onChange={(event) => field("devHoursPerDay", event.target.value)}
                />
                <p className="text-[13px] text-slate-500">
                  Story work; the other {Math.max(0, draft.hoursPerDay - draft.devHoursPerDay)}h are preparations.
                </p>
              </label>
              <label className="block space-y-1">
                <span className="text-sm font-medium text-slate-800">Workday start (hour, 0–23)</span>
                <input
                  type="number"
                  min={0}
                  max={23}
                  disabled={!canEditShared}
                  className="field-input"
                  value={draft.workdayStartHour}
                  onChange={(event) => field("workdayStartHour", event.target.value)}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-sm font-medium text-slate-800">Normal sprint length (working days)</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  disabled={!canEditShared}
                  className="field-input"
                  value={draft.sprintWorkingDays}
                  onChange={(event) => field("sprintWorkingDays", event.target.value)}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-sm font-medium text-slate-800">Default release ordering for new squads</span>
                <select
                  disabled={!canEditShared}
                  className="field-input"
                  value={draft.defaultReleaseStrategy}
                  onChange={(event) =>
                    setDraft({ ...draft, defaultReleaseStrategy: event.target.value as ReleaseStrategy })
                  }
                >
                  {RELEASE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset className="space-y-1">
                <legend className="text-sm font-medium text-slate-800">Weekend days</legend>
                <div className="flex flex-wrap gap-2">
                  {WEEKDAYS.map((day) => (
                    <label key={day} className="flex items-center gap-1 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        disabled={!canEditShared}
                        checked={draft.weekendDays.includes(day)}
                        onChange={() => toggleWeekendDay(day)}
                      />
                      {weekdayName(day).slice(0, 3)}
                    </label>
                  ))}
                </div>
                <p className="text-[13px] text-slate-500">
                  {draftWeekendValid
                    ? `Release warning on ${weekdayName(lastWorkingWeekday(draft))} (last working day before the weekend). Biweekly planning day: ${weekdayName(firstWorkingWeekday(draft))} (first working day after it).`
                    : "Pick from 1 to 5 weekend days."}
                </p>
              </fieldset>
              <label className="block space-y-1">
                <span className="text-sm font-medium text-slate-800">Production release cutoff (hour, 0–23)</span>
                <input
                  type="number"
                  min={0}
                  max={23}
                  disabled={!canEditShared}
                  className="field-input"
                  value={draft.releaseCutoffHour}
                  onChange={(event) => field("releaseCutoffHour", event.target.value)}
                />
                <p className="text-[13px] text-slate-500">A production release after this hour moves to the next working day.</p>
              </label>
              <label className="block space-y-1">
                <span className="text-sm font-medium text-slate-800">Next-day release time (hour, 0–23)</span>
                <input
                  type="number"
                  min={0}
                  max={23}
                  disabled={!canEditShared}
                  className="field-input"
                  value={draft.nextDayReleaseHour}
                  onChange={(event) => field("nextDayReleaseHour", event.target.value)}
                />
                <p className="text-[13px] text-slate-500">When a production release moved past the cutoff happens.</p>
              </label>
            </div>
            <PublicHolidays
              holidays={draft.holidays}
              canEdit={canEditShared}
              sprintDays={sprintDays}
              onChange={(holidays) => setDraft({ ...draft, holidays })}
            />
          </div>
        ) : loadError ? null : (
          <p className="text-sm text-slate-500">Loading…</p>
        )}
        {canEditShared ? (
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="btn-primary disabled:opacity-50"
              disabled={!dirty || saving || !draftWeekendValid}
              onClick={() => setAskApply(true)}
            >
              Save shared settings
            </button>
            {dirty ? (
              <button type="button" className="btn-secondary" disabled={saving} onClick={() => setEdits(null)}>
                Discard
              </button>
            ) : null}
          </div>
        ) : null}
        {message ? (
          <p className={message.tone === "error" ? "text-sm text-rose-700" : "text-sm text-emerald-700"}>{message.text}</p>
        ) : null}
      </section>

      <BoardSettingsForm canEdit={canEditShared} />
      <StoryStatusesForm canEdit={canEditShared} />
      <ReservedActivitiesForm
        canEdit={canEditShared}
        normalWorkingDays={(settings ?? SPRINT_SETTINGS_DEFAULTS).sprintWorkingDays}
        hoursPerDay={(settings ?? SPRINT_SETTINGS_DEFAULTS).hoursPerDay}
      />

      {askApply ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="presentation">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="apply-sprint-settings-title"
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-xl"
          >
            <h3 id="apply-sprint-settings-title" className="text-base font-semibold text-slate-900">
              When should these settings apply?
            </h3>
            <p className="text-sm text-slate-600">
              Hours per day, workday start, normal sprint length, holidays, weekend days and release times. Each squad
              keeps its own sprint dates and release ordering.
            </p>
            <div className="flex flex-col gap-2">
              <button type="button" className="btn-primary" disabled={saving} onClick={() => void save("now")}>
                Now — change every squad&apos;s current sprint
              </button>
              <button type="button" className="btn-secondary" disabled={saving} onClick={() => void save("next_sprint")}>
                From each squad&apos;s next sprint
              </button>
              <button type="button" className="btn-secondary" disabled={saving} onClick={() => setAskApply(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
