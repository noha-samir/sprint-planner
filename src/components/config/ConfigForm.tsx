"use client";

import { useSession } from "next-auth/react";
import { format, parseISO } from "date-fns";
import { sessionCapabilities } from "@/lib/access/control";
import { PublicHolidays } from "@/components/config/PublicHolidays";
import { SprintWindowCalendar } from "@/components/config/SprintWindowCalendar";
import {
  dateKey,
  getSprintSlotCalendarDays,
  getSprintWindowEnd,
  getSprintWorkingDayCountInWindow,
} from "@/lib/scheduler/calendar";
import type { ReleaseStrategy } from "@/lib/scheduler/types";
import { usePlannerStore } from "@/store/usePlannerStore";

const clampWorkdayStartHour = (value: number) => Math.max(0, Math.min(23, Math.trunc(value) || 0));

export function ConfigForm() {
  const { data: session } = useSession();
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const isEditor = Boolean(sessionCapabilities(session, activeSquadId)?.canEditOpsTabs);
  const { config, updateConfig } = usePlannerStore();
  const workingDays = getSprintWorkingDayCountInWindow(config);
  const windowEnd = getSprintWindowEnd(config);
  const slotKeys = new Set(getSprintSlotCalendarDays(config).map((day) => dateKey(day)));
  const holidays = [...config.extraHolidays].filter((day) => slotKeys.has(day)).sort();

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <section className="squad-panel space-y-1 p-4">
        <h3 className="text-sm font-semibold text-slate-900">Sprint window</h3>
        <p className="text-sm text-slate-700">
          Starts {format(parseISO(config.sprintStartDate), "d MMM yyyy")} · Ends {format(windowEnd, "d MMM yyyy")} ·{" "}
          {workingDays} working {workingDays === 1 ? "day" : "days"}
        </p>
        <p className="text-sm text-slate-700">
          Holidays in this sprint:{" "}
          {holidays.length === 0
            ? "None"
            : holidays.map((day) => format(parseISO(day), "d MMM yyyy")).join(", ")}
        </p>
      </section>
      <SprintWindowCalendar />
      <div className="grid gap-4 lg:grid-cols-2">
      <section className="squad-panel space-y-4 p-4">
        <h3 className="text-sm font-semibold text-slate-900">Calendar</h3>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-slate-800">Sprint start date</span>
          <input
            type="date"
            disabled={!isEditor}
            className="field-input"
            value={config.sprintStartDate}
            onChange={(event) =>
              updateConfig({
                sprintStartDate: event.target.value,
                planningSunday: event.target.value,
                ...(config.sprintEndDate && config.sprintEndDate < event.target.value ? { sprintEndDate: null } : {}),
              })
            }
          />
          <p className="text-[13px] text-slate-500">
            That day and every 14 days after are non-working. Sundays in between still count as sprint days.
          </p>
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-slate-800">Sprint end date</span>
          <div className="flex items-center gap-2">
            <input
              type="date"
              disabled={!isEditor}
              className="field-input min-w-0 flex-1"
              min={config.sprintStartDate}
              value={config.sprintEndDate ?? ""}
              onChange={(event) => {
                const next = event.target.value;
                if (next && next < config.sprintStartDate) return;
                updateConfig({ sprintEndDate: next || null });
              }}
            />
            {config.sprintEndDate ? (
              <button
                type="button"
                className="btn-secondary shrink-0 px-2.5 py-1.5 text-xs"
                disabled={!isEditor}
                onClick={() => updateConfig({ sprintEndDate: null })}
              >
                Normal length
              </button>
            ) : null}
          </div>
          <p className="text-[13px] text-slate-500">
            {config.sprintEndDate
              ? "Custom end date. Clear it to go back to the normal two-week length."
              : "Leave empty for the normal two-week sprint."}
          </p>
        </label>
        <PublicHolidays canEdit={isEditor} />
      </section>
      <section className="squad-panel h-fit space-y-4 p-4">
        <h3 className="text-sm font-semibold text-slate-900">Working day</h3>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-slate-800">Hours per day</span>
          <input
            type="number"
            disabled={!isEditor}
            className="field-input"
            value={config.hoursPerDay}
            onChange={(event) => updateConfig({ hoursPerDay: Number(event.target.value) || 8 })}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-slate-800">Workday start (hour, 0–23)</span>
          <input
            type="number"
            min={0}
            max={23}
            disabled={!isEditor}
            title="First working hour of the day (local), e.g. 11 after standups."
            className="field-input"
            value={config.workdayStartHour ?? 11}
            onChange={(event) =>
              updateConfig({ workdayStartHour: clampWorkdayStartHour(Number(event.target.value)) })
            }
          />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-slate-800">Release ordering (non–PO-priority stories)</span>
          <select
            disabled={!isEditor}
            className="field-input"
            value={config.releaseStrategy ?? "earliestStoriesFirst"}
            onChange={(event) => updateConfig({ releaseStrategy: event.target.value as ReleaseStrategy })}
          >
            <option value="earliestStoriesFirst">Earlier releases first (default)</option>
            <option value="latestReleaseOnly">Latest release only (legacy)</option>
          </select>
        </label>
      </section>
      </div>
    </div>
  );
}
