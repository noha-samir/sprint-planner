"use client";

import { useState } from "react";
import { normalizeHolidayDates } from "@/lib/scheduler/sharedSprintSettings";

type Props = {
  /** The shared holiday calendar (yyyy-MM-dd). */
  holidays: string[];
  canEdit: boolean;
  onChange: (holidays: string[]) => void;
  /** Dates of the open squad's current sprint, to mark which holidays fall inside it. */
  sprintDays: ReadonlySet<string>;
};

/** The public holiday calendar every squad shares. Past holidays stay on the list. */
export function PublicHolidays({ holidays, canEdit, onChange, sprintDays }: Props) {
  const [holidayDate, setHolidayDate] = useState("");

  const addHoliday = () => {
    const date = holidayDate.trim();
    if (!date || holidays.includes(date)) return;
    onChange(normalizeHolidayDates([...holidays, date]));
    setHolidayDate("");
  };

  return (
    <div className="space-y-2">
      <span className="text-sm font-medium text-slate-800">Public holidays</span>
      {canEdit ? (
        <div className="flex gap-2">
          <input
            type="date"
            className="field-input"
            value={holidayDate}
            onChange={(event) => setHolidayDate(event.target.value)}
          />
          <button type="button" className="btn-primary shrink-0 disabled:opacity-50" disabled={!holidayDate} onClick={addHoliday}>
            Add
          </button>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {holidays.length === 0 ? (
          <p className="text-xs text-slate-500">No public holidays yet.</p>
        ) : (
          holidays.map((date) => (
            <span
              key={date}
              className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs text-slate-800"
            >
              {date}
              {sprintDays.has(date) ? <span className="text-[10px] text-sky-800">in this sprint</span> : null}
              {canEdit ? (
                <button
                  type="button"
                  className="text-[10px] font-semibold text-rose-700"
                  onClick={() => onChange(holidays.filter((day) => day !== date))}
                >
                  Remove
                </button>
              ) : null}
            </span>
          ))
        )}
      </div>
    </div>
  );
}
