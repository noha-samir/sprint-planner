"use client";

import { useMemo, useState } from "react";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  endOfYear,
  format,
  isSameMonth,
  startOfMonth,
  startOfWeek,
  startOfYear,
} from "date-fns";
import { dateKey, isNonWorkingDay } from "@/lib/scheduler/calendar";
import { expandDateRange, summarizeVacationRangesBetween, type VacationSpan } from "@/lib/planner/personCapacity";
import type { Config } from "@/lib/scheduler/types";

export type VacationCalendarPerson = {
  accountId: string;
  name: string;
  team: string;
  vacations: VacationSpan[];
};

type Props = {
  people: VacationCalendarPerson[];
  config: Config;
  onOpenPerson: (accountId: string) => void;
  /** Open squad. Changing it reloads this squad's year and opens the current month. */
  squadId?: string | null;
  /** Fill the Vacation tab instead of opening over the page. */
  embedded?: boolean;
  onClose?: () => void;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const rangesOverlapYear = (ranges: VacationSpan[], yearStartKey: string, yearEndKey: string) =>
  ranges.filter((range) => range.startDate <= yearEndKey && range.endDate >= yearStartKey);

/**
 * Days off for the open squad across the year, opened on the current month, plus that squad's list.
 */
export function VacationCalendarModal({
  people,
  config,
  onOpenPerson,
  squadId = null,
  embedded = false,
  onClose,
}: Props) {
  const [month, setMonth] = useState(() => startOfMonth(new Date()));

  // Back to this month when the squad changes (during render, not in an effect).
  const [monthSquadId, setMonthSquadId] = useState(squadId);
  if (monthSquadId !== squadId) {
    setMonthSquadId(squadId);
    setMonth(startOfMonth(new Date()));
  }

  const report = useMemo(() => {
    const yearStart = startOfYear(month);
    const yearEnd = endOfYear(month);
    const yearStartKey = format(yearStart, "yyyy-MM-dd");
    const yearEndKey = format(yearEnd, "yyyy-MM-dd");
    const rows = people.map((person) => ({
      ...person,
      summary: summarizeVacationRangesBetween(config, person.vacations, yearStart, yearEnd),
      days: new Set(person.vacations.flatMap((range) => expandDateRange(range.startDate, range.endDate))),
      yearRanges: rangesOverlapYear(person.vacations, yearStartKey, yearEndKey),
    }));
    const days = eachDayOfInterval({
      start: startOfWeek(startOfMonth(month), { weekStartsOn: 0 }),
      end: endOfWeek(endOfMonth(month), { weekStartsOn: 0 }),
    });
    const namesByDay = new Map<string, string[]>();
    for (const person of rows) {
      for (const day of person.days) {
        const names = namesByDay.get(day) ?? [];
        names.push(person.name);
        namesByDay.set(day, names);
      }
    }
    const ordered = [...rows].sort((a, b) => a.name.localeCompare(b.name));
    const peopleOff = rows.filter((person) => person.summary.workingDayKeys.length > 0).length;
    const workingDays = rows.reduce((sum, person) => sum + person.summary.workingDayKeys.length, 0);
    const hoursOff = rows.reduce((sum, person) => sum + person.summary.hoursOff, 0);
    return { rows: ordered, days, namesByDay, peopleOff, workingDays, hoursOff, year: month.getFullYear() };
  }, [people, config, month]);

  const weeks = Math.max(1, report.days.length / 7);
  const peopleCols = report.rows.length > 16 ? 2 : 1;
  const peopleRows = Math.max(1, Math.ceil(report.rows.length / peopleCols));

  const body = (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden px-3 py-2">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="btn-secondary px-2 py-1 text-sm"
            aria-label="Previous month"
            onClick={() => setMonth((value) => startOfMonth(addMonths(value, -1)))}
          >
            ‹
          </button>
          <h3 className="min-w-32 text-center text-sm font-semibold text-slate-900">{format(month, "MMMM yyyy")}</h3>
          <button
            type="button"
            className="btn-secondary px-2 py-1 text-sm"
            aria-label="Next month"
            onClick={() => setMonth((value) => startOfMonth(addMonths(value, 1)))}
          >
            ›
          </button>
        </div>
        <p className="text-xs font-semibold tabular-nums text-slate-700">
          {report.year}: {report.peopleOff} people off · {report.workingDays} working days · {report.hoursOff}h
        </p>
      </div>
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1.2fr)_minmax(0,0.8fr)] gap-2 xl:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.85fr)] xl:grid-rows-1">
        <div
          className="grid h-full min-h-0 gap-px"
          style={{
            gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
            gridTemplateRows: `1.1rem repeat(${weeks}, minmax(0, 1fr))`,
          }}
        >
          {WEEKDAYS.map((label) => (
            <p key={label} className="text-center text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              {label}
            </p>
          ))}
          {report.days.map((day) => {
            const key = dateKey(day);
            const inMonth = isSameMonth(day, month);
            const names = inMonth ? report.namesByDay.get(key) ?? [] : [];
            const holiday = inMonth && config.extraHolidays.includes(key);
            const closed = isNonWorkingDay(day, config);
            return (
              <div
                key={key}
                title={names.join(", ")}
                className={`flex h-full min-h-0 flex-col overflow-hidden rounded px-1 py-0.5 ${
                  !inMonth
                    ? "bg-transparent"
                    : names.length > 0
                      ? "border border-amber-300 bg-amber-50"
                      : holiday
                        ? "border border-sky-300 bg-sky-50"
                        : closed
                          ? "border border-slate-200 bg-slate-50"
                          : "border border-slate-200 bg-white"
                }`}
              >
                {inMonth ? (
                  <>
                    <p className="text-[10px] font-semibold leading-none tabular-nums text-slate-700">{format(day, "d")}</p>
                    {holiday ? <p className="truncate text-[10px] font-semibold leading-tight text-sky-800">Holiday</p> : null}
                    <div className="min-h-0 flex-1 overflow-hidden">
                      {names.map((personName) => (
                        <p key={personName} className="truncate text-[10px] leading-tight text-slate-800">
                          {personName}
                        </p>
                      ))}
                    </div>
                  </>
                ) : null}
              </div>
            );
          })}
        </div>
        <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200">
          <h4 className="shrink-0 border-b border-slate-200 px-2 py-1 text-xs font-semibold text-slate-900">
            Squad
            <span className="ml-2 font-normal text-slate-500">{report.rows.length}</span>
          </h4>
          {report.rows.length === 0 ? (
            <p className="px-2 py-3 text-xs text-slate-500">No one on this squad yet.</p>
          ) : (
            <ul
              className="grid min-h-0 flex-1"
              style={{
                gridTemplateColumns: `repeat(${peopleCols}, minmax(0, 1fr))`,
                gridTemplateRows: `repeat(${peopleRows}, minmax(0, 1fr))`,
              }}
            >
              {report.rows.map((person) => {
                const ranges =
                  person.yearRanges.length === 0
                    ? `No days off in ${report.year}`
                    : person.yearRanges.map((range) => `${range.startDate} – ${range.endDate}`).join(" · ");
                return (
                  <li key={person.accountId} className="min-h-0 border-b border-slate-100">
                    <button
                      type="button"
                      title={`${person.name} · ${ranges} · ${person.summary.workingDayKeys.length}d · ${person.summary.hoursOff}h`}
                      className="flex h-full min-h-0 w-full items-center gap-2 px-2 text-left hover:bg-slate-50"
                      onClick={() => onOpenPerson(person.accountId)}
                    >
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-slate-900">
                        {person.name}
                        <span className="ml-1 font-normal text-slate-500">{person.team}</span>
                        <span className="ml-1 font-normal text-slate-500">{ranges}</span>
                      </span>
                      <span className="shrink-0 text-[11px] tabular-nums text-slate-700">
                        {person.summary.workingDayKeys.length}d · {person.summary.hoursOff}h
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );

  if (embedded) {
    return <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{body}</div>;
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="vacation-calendar-title"
      >
        {body}
      </div>
    </div>
  );
}
