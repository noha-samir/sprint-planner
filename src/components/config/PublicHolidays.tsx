"use client";

import { format } from "date-fns";
import { useState } from "react";
import {
  dateKey,
  getSprintSlotCalendarDays,
  getSprintWindowEnd,
  getSprintWorkingDayCountInWindow,
  totalWorkingHoursForSprint,
} from "@/lib/scheduler/calendar";
import { withExtraHoliday, withoutExtraHoliday } from "@/lib/scheduler/publicHolidays";
import { usePlannerStore } from "@/store/usePlannerStore";

type Props = {
  canEdit: boolean;
  /** Called with the yyyy-MM-dd that was stored, so a calendar can open that month. */
  onAdded?: (date: string) => void;
};

/**
 * Public holidays for the open squad, plus this sprint's working days after those holidays.
 * Adding or removing a date writes the same sprint calendar the Sprint tab uses.
 */
export function PublicHolidays({ canEdit, onAdded }: Props) {
  const config = usePlannerStore((state) => state.config);
  const updateConfig = usePlannerStore((state) => state.updateConfig);
  const [holidayDate, setHolidayDate] = useState("");
  const workingDays = getSprintWorkingDayCountInWindow(config);
  const hours = totalWorkingHoursForSprint(config);
  const windowEnd = getSprintWindowEnd(config);
  const sprintDays = new Set(getSprintSlotCalendarDays(config).map((day) => dateKey(day)));

  const addHoliday = () => {
    const next = withExtraHoliday(config.extraHolidays, holidayDate);
    if (next === config.extraHolidays) return;
    updateConfig({ extraHolidays: next });
    onAdded?.(holidayDate.trim());
    setHolidayDate("");
  };

  const holidayChips = config.extraHolidays.length === 0 ? (
    <p className="text-xs text-slate-500">No public holidays yet.</p>
  ) : (
    config.extraHolidays.map((date) => (
      <span
        key={date}
        className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs text-slate-800"
      >
        {date}
        {sprintDays.has(date) ? <span className="text-[10px] text-sky-800">in this sprint</span> : null}
        <button
          type="button"
          className="text-[10px] font-semibold text-rose-700 disabled:opacity-50"
          disabled={!canEdit}
          onClick={() => updateConfig({ extraHolidays: withoutExtraHoliday(config.extraHolidays, date) })}
        >
          Remove
        </button>
      </span>
    ))
  );

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">This sprint</p>
        <p className="mt-0.5 font-semibold tabular-nums">
          {workingDays} working {workingDays === 1 ? "day" : "days"} · {hours}h
        </p>
        <p className="text-slate-600">Ends {format(windowEnd, "EEE dd MMM, yyyy")}</p>
      </div>
      <div className="space-y-2">
        <span className="text-sm font-medium text-slate-800">Public holidays</span>
        <div className="flex gap-2">
          <input
            type="date"
            disabled={!canEdit}
            className="field-input"
            value={holidayDate}
            onChange={(event) => setHolidayDate(event.target.value)}
          />
          <button type="button" className="btn-primary shrink-0 disabled:opacity-50" disabled={!canEdit} onClick={addHoliday}>
            Add
          </button>
        </div>
        <div className="flex flex-wrap gap-2">{holidayChips}</div>
      </div>
    </div>
  );
}
