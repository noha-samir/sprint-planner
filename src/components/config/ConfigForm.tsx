"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { format, parseISO } from "date-fns";
import { sessionCapabilities } from "@/lib/access/control";
import { BoardSettingsForm } from "@/components/config/BoardSettingsForm";
import { StoryStatusesForm } from "@/components/config/StoryStatusesForm";
import { JiraHoursRulesForm } from "@/components/config/JiraHoursRulesForm";
import { ReservedActivitiesForm } from "@/components/config/ReservedActivitiesForm";
import { PublicHolidays } from "@/components/config/PublicHolidays";
import { SprintWindowCalendar } from "@/components/config/SprintWindowCalendar";
import {
  FieldGroup,
  SettingsSection,
  SettingsSectionsProvider,
  SettingsSectionsToolbar,
} from "@/components/config/SettingsSection";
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
import { MessageToast } from "@/components/layout/FloatingToast";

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

const isDateKey = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

/** The page's sections, in order (all hidden at first). */
const SECTION_IDS = [
  "squad-sprint",
  "who-is-off",
  "shared-sprint",
  "mobile-apps",
  "story-statuses",
  "jira-hours",
  "reserved-activities",
];

/**
 * Squad → Sprint settings, in sections that start hidden. The open squad's current sprint (its EM starts and ends
 * sprints from the Dashboard; a super admin picks the release ordering) and who is off, then the settings every
 * squad shares (a super admin edits them). Everyone signed in sees every section.
 */
export function ConfigForm() {
  const { data: session } = useSession();
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const capabilities = sessionCapabilities(session, activeSquadId);
  const canEditShared = Boolean(capabilities?.canManageUsers);
  const { config, updateConfig } = usePlannerStore();
  const { settings, error: loadError } = useSharedSprintSettings();

  /** Unsaved edits; null shows the saved settings. */
  const [edits, setEdits] = useState<SharedSprintSettings | null>(null);
  const draft = edits ?? settings;
  const setDraft = (next: SharedSprintSettings | null) => setEdits(next);
  const [askApply, setAskApply] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  /** Super admin: unsaved sprint start and end (end empty = the normal sprint length); null shows the saved dates. */
  const [datesDraft, setDatesDraft] = useState<{ start: string; end: string } | null>(null);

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
    key: "hoursPerDay" | "workdayStartHour" | "sprintWorkingDays" | "releaseCutoffHour" | "nextDayReleaseHour",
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
  const savedEnd = typeof config.sprintEndDate === "string" ? config.sprintEndDate : "";
  const dates = datesDraft ?? { start: config.sprintStartDate, end: savedEnd };
  const datesValid = isDateKey(dates.start) && (dates.end === "" || (isDateKey(dates.end) && dates.end >= dates.start));
  const datesDirty = dates.start !== config.sprintStartDate || dates.end !== savedEnd;
  const saveDates = () => {
    if (!datesValid || !datesDirty) return;
    updateConfig({ sprintStartDate: dates.start, sprintEndDate: dates.end || null });
    setDatesDraft(null);
    setMessage({ tone: "success", text: "Sprint dates changed. The board re-plans with them and saves." });
  };
  // The squad's sprint keeps the working day it started with; the shared one applies from its next sprint.
  const sharedDayDiffers = Boolean(
    settings &&
      (settings.hoursPerDay !== config.hoursPerDay || settings.workdayStartHour !== (config.workdayStartHour ?? 10)),
  );

  const sharedSummary = draft
    ? `${draft.hoursPerDay} h a day from ${hourLabel(draft.workdayStartHour)} · ${draft.sprintWorkingDays}-day sprints · weekend ${weekdayList(draft.weekendDays)} · ${draft.holidays.length} public ${draft.holidays.length === 1 ? "holiday" : "holidays"}`
    : "Loading…";
  const numberField = (
    key: "hoursPerDay" | "workdayStartHour" | "sprintWorkingDays" | "releaseCutoffHour" | "nextDayReleaseHour",
    label: string,
    min: number,
    max: number,
    hint?: string,
  ) =>
    draft ? (
      <label className="block space-y-1">
        <span className="text-[13px] font-medium text-slate-700">{label}</span>
        <input
          type="number"
          min={min}
          max={max}
          disabled={!canEditShared}
          className="field-input"
          value={draft[key]}
          onChange={(event) => field(key, event.target.value)}
        />
        {hint ? <p className="text-[12px] text-slate-500">{hint}</p> : null}
      </label>
    ) : null;

  return (
    <SettingsSectionsProvider ids={SECTION_IDS}>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3">
        <SettingsSectionsToolbar count={SECTION_IDS.length} />

        <SettingsSection
          id="squad-sprint"
          icon="🏁"
          title="This squad's sprint"
          scope="squad"
          canEdit={canEditShared}
          editNote="Only a super admin can change this sprint's dates and release ordering. The squad's engineering manager starts and ends sprints from the Dashboard (Start New Sprint)."
          summary={`${format(parseISO(config.sprintStartDate), "d MMM")} – ${format(windowEnd, "d MMM yyyy")} · ${workingDays} working ${workingDays === 1 ? "day" : "days"} · ${totalWorkingHoursForSprint(config)} h`}
        >
          <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Starts", format(parseISO(config.sprintStartDate), "EEE d MMM yyyy")],
              ["Ends", format(windowEnd, "EEE d MMM yyyy")],
              ["Working days", `${workingDays} · ${totalWorkingHoursForSprint(config)} h`],
              [
                "Working day",
                `${config.hoursPerDay} h from ${hourLabel(config.workdayStartHour ?? 10)}${
                  sharedDayDiffers && settings
                    ? ` (shared: ${settings.hoursPerDay} h from ${hourLabel(settings.workdayStartHour)}, from the next sprint)`
                    : ""
                }`,
              ],
              ["Weekend", weekdayList(sprintWeekend)],
              ["Planning day", weekdayName(firstWorkingWeekday(config))],
              ["Release warning", weekdayName(lastWorkingWeekday(config))],
              [
                "Late production releases",
                `After ${hourLabel(config.releaseCutoffHour ?? 16)} → next working day at ${hourLabel(config.nextDayReleaseHour ?? 10)}`,
              ],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
                <dd className="text-[13px] font-medium text-slate-900">{value}</dd>
              </div>
            ))}
          </dl>
          {sharedDayDiffers ? (
            <p className="text-[12px] text-amber-800">
              This sprint keeps the working day it started with. To use the shared one now, a super admin saves
              &quot;Working days, hours and holidays&quot; below and picks &quot;apply now&quot;.
            </p>
          ) : null}
          {canEditShared ? (
            <FieldGroup title="Sprint dates (super admin)">
              <div className="flex flex-wrap items-end gap-3">
                <label className="space-y-1">
                  <span className="text-[13px] font-medium text-slate-700">Starts</span>
                  <input
                    type="date"
                    className="field-input"
                    value={dates.start}
                    onChange={(event) => setDatesDraft({ ...dates, start: event.target.value })}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[13px] font-medium text-slate-700">Ends</span>
                  <input
                    type="date"
                    className="field-input"
                    min={dates.start}
                    value={dates.end}
                    onChange={(event) => setDatesDraft({ ...dates, end: event.target.value })}
                  />
                </label>
                {dates.end ? (
                  <button type="button" className="btn-secondary" onClick={() => setDatesDraft({ ...dates, end: "" })}>
                    Normal length
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn-primary disabled:opacity-50"
                  disabled={!datesDirty || !datesValid}
                  onClick={saveDates}
                >
                  Save dates
                </button>
                {datesDirty ? (
                  <button type="button" className="btn-secondary" onClick={() => setDatesDraft(null)}>
                    Discard
                  </button>
                ) : null}
              </div>
              <p className="text-[12px] text-slate-500">
                {dates.end
                  ? "The sprint runs from the start to this end date."
                  : `No end date: the sprint keeps its normal length (${config.sprintWorkingDays} days) from the start.`}{" "}
                The board re-plans with the new dates. To close this sprint and start the next, use Start New Sprint on
                the Dashboard.
                {!datesValid ? " The end date must be on or after the start." : ""}
              </p>
            </FieldGroup>
          ) : null}
          <p className="text-[13px] text-slate-700">
            <span className="font-medium">Holidays in this sprint:</span>{" "}
            {holidaysInSprint.length === 0
              ? "None"
              : holidaysInSprint.map((day) => format(parseISO(day), "EEE d MMM")).join(", ")}
          </p>
          <label className="block max-w-md space-y-1">
            <span className="text-[13px] font-medium text-slate-700">Release ordering (stories without PO priority)</span>
            <select
              disabled={!canEditShared}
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
        </SettingsSection>

        <SprintWindowCalendar />

        <SettingsSection
          id="shared-sprint"
          icon="⏱️"
          title="Working days, hours and holidays"
          scope="all"
          canEdit={canEditShared}
          editNote="Set by a super admin. Each squad's sprint uses them from the sprint they start in."
          dirty={dirty}
          summary={sharedSummary}
        >
          {loadError ? <p className="text-sm text-rose-700">{loadError}</p> : null}
          {draft ? (
            <div className="grid gap-3 lg:grid-cols-2">
              <FieldGroup title="Working time">
                <div className="grid gap-3 sm:grid-cols-3">
                  {numberField("hoursPerDay", "Hours per day", 1, 24)}
                  {numberField("workdayStartHour", "Day starts (hour)", 0, 23)}
                  {numberField("sprintWorkingDays", "Sprint length (days)", 1, 60)}
                </div>
                <p className="text-[12px] text-slate-500">
                  Hours per day include breaks, meetings and stand-ups. Sprint length counts working days.
                </p>
              </FieldGroup>
              <FieldGroup
                title="Weekend"
                hint={
                  draftWeekendValid
                    ? `Release warning on ${weekdayName(lastWorkingWeekday(draft))} (last working day before the weekend). Planning day: ${weekdayName(firstWorkingWeekday(draft))} (first working day after it).`
                    : "Pick from 1 to 5 weekend days."
                }
              >
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Weekend days">
                  {WEEKDAYS.map((day) => (
                    <label
                      key={day}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[13px] text-slate-700 has-[:checked]:border-sky-400 has-[:checked]:bg-sky-50 has-[:checked]:font-semibold has-[:checked]:text-sky-800 has-[:disabled]:cursor-default"
                    >
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5"
                        disabled={!canEditShared}
                        checked={draft.weekendDays.includes(day)}
                        onChange={() => toggleWeekendDay(day)}
                      />
                      {weekdayName(day).slice(0, 3)}
                    </label>
                  ))}
                </div>
              </FieldGroup>
              <FieldGroup title="Releases">
                <label className="block space-y-1">
                  <span className="text-[13px] font-medium text-slate-700">Default release ordering for new squads</span>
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
                <div className="grid gap-3 sm:grid-cols-2">
                  {numberField(
                    "releaseCutoffHour",
                    "Production release cutoff (hour)",
                    0,
                    23,
                    "A production release after this hour moves to the next working day.",
                  )}
                  {numberField(
                    "nextDayReleaseHour",
                    "Next-day release time (hour)",
                    0,
                    23,
                    "When a release moved past the cutoff happens.",
                  )}
                </div>
              </FieldGroup>
              <FieldGroup title="Public holidays" hint="Shared by every squad. Past holidays stay on the list.">
                <PublicHolidays
                  holidays={draft.holidays}
                  canEdit={canEditShared}
                  sprintDays={sprintDays}
                  onChange={(holidays) => setDraft({ ...draft, holidays })}
                />
              </FieldGroup>
            </div>
          ) : loadError ? null : (
            <p className="text-sm text-slate-500">Loading…</p>
          )}
          {canEditShared ? (
            <div className="flex flex-wrap items-center gap-3">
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
              <span className="text-[12px] text-slate-500">
                Saving asks whether current sprints change now or from their next sprint.
              </span>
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

        <BoardSettingsForm canEdit={canEditShared} />
        <StoryStatusesForm canEdit={canEditShared} />
        <JiraHoursRulesForm canEdit={canEditShared} />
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
    </SettingsSectionsProvider>
  );
}
