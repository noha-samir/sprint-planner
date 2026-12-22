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
import { dateKey, getSprintSlotCalendarDays, weekendDaysOf } from "@/lib/scheduler/calendar";
import { summarizeVacationRangesBetween, type VacationSpan } from "@/lib/planner/personCapacity";
import { layoutWeekBars, vacationColorAt, type VacationBarInput } from "@/lib/planner/vacationCalendarLayout";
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
/** Height of one bar lane and the day-number strip above the bars, in rem. */
const LANE_REM = 1.35;
const DAY_LABEL_REM = 1.45;

const rangesOverlapYear = (ranges: VacationSpan[], yearStartKey: string, yearEndKey: string) =>
  ranges.filter((range) => range.startDate <= yearEndKey && range.endDate >= yearStartKey);

const shortRange = (range: VacationSpan) =>
  range.startDate === range.endDate
    ? format(new Date(`${range.startDate}T00:00:00`), "d MMM")
    : `${format(new Date(`${range.startDate}T00:00:00`), "d MMM")} – ${format(new Date(`${range.endDate}T00:00:00`), "d MMM")}`;

/**
 * Days off for the open squad on a month grid: one colour per person, each vacation a connected bar,
 * the current sprint's days highlighted, and the squad list with each person's days off this year.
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
  const [focusId, setFocusId] = useState<string | null>(null);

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
    const rows = [...people]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((person, index) => ({
        ...person,
        color: vacationColorAt(index),
        summary: summarizeVacationRangesBetween(config, person.vacations, yearStart, yearEnd),
        yearRanges: rangesOverlapYear(person.vacations, yearStartKey, yearEndKey),
      }));
    const byId = new Map(rows.map((row) => [row.accountId, row]));
    const days = eachDayOfInterval({
      start: startOfWeek(startOfMonth(month), { weekStartsOn: 0 }),
      end: endOfWeek(endOfMonth(month), { weekStartsOn: 0 }),
    });
    const ranges: VacationBarInput[] = rows.flatMap((person) =>
      person.vacations.map((range) => ({ personId: person.accountId, startDate: range.startDate, endDate: range.endDate })),
    );
    const weeks = Array.from({ length: days.length / 7 }, (_, index) => {
      const weekDays = days.slice(index * 7, index * 7 + 7);
      const bars = layoutWeekBars(
        weekDays.map((day) => dateKey(day)),
        ranges,
      );
      const lanes = bars.reduce((max, bar) => Math.max(max, bar.lane + 1), 0);
      return { weekDays, bars, lanes };
    });
    const sprintDays = getSprintSlotCalendarDays(config).map((day) => dateKey(day));
    const peopleOff = rows.filter((person) => person.summary.workingDayKeys.length > 0).length;
    const workingDays = rows.reduce((sum, person) => sum + person.summary.workingDayKeys.length, 0);
    const hoursOff = rows.reduce((sum, person) => sum + person.summary.hoursOff, 0);
    return {
      rows,
      byId,
      weeks,
      sprintFirst: sprintDays[0] ?? null,
      sprintLast: sprintDays[sprintDays.length - 1] ?? null,
      peopleOff,
      workingDays,
      hoursOff,
      year: month.getFullYear(),
    };
  }, [people, config, month]);

  const todayKey = dateKey(new Date());
  const sprintLabel =
    report.sprintFirst && report.sprintLast
      ? `${format(new Date(`${report.sprintFirst}T00:00:00`), "d MMM")} – ${format(new Date(`${report.sprintLast}T00:00:00`), "d MMM")}`
      : null;

  const body = (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden px-3 py-2">
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1">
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
          <button
            type="button"
            className="btn-secondary ml-1 px-2 py-1 text-xs"
            onClick={() => setMonth(startOfMonth(new Date()))}
          >
            Today
          </button>
        </div>
        <p className="text-xs font-semibold tabular-nums text-slate-700">
          {report.year}: {report.peopleOff} {report.peopleOff === 1 ? "person" : "people"} off · {report.workingDays} working days · {report.hoursOff}h
        </p>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
          {sprintLabel ? (
            <span className="inline-flex items-center gap-1">
              <span className="vacation-cal-key vacation-cal-sprint" /> Current sprint ({sprintLabel})
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1">
            <span className="vacation-cal-key vacation-cal-holiday" /> Public holiday
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="vacation-cal-key vacation-cal-closed" /> Weekend
          </span>
        </div>
      </div>
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1.3fr)_minmax(0,0.7fr)] gap-2 xl:grid-cols-[minmax(0,1.5fr)_minmax(17rem,0.7fr)] xl:grid-rows-1">
        <div className="vacation-cal bg-white" aria-label={`Days off in ${format(month, "MMMM yyyy")}`}>
          <div className="grid shrink-0 grid-cols-7">
            {WEEKDAYS.map((label) => (
              <p key={label} className="py-1 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                {label}
              </p>
            ))}
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {report.weeks.map(({ weekDays, bars, lanes }) => (
              <div
                key={dateKey(weekDays[0])}
                className="vacation-cal-week"
                style={{ minHeight: `${DAY_LABEL_REM + Math.max(lanes, 1) * LANE_REM + 0.35}rem` }}
              >
                <div className="absolute inset-0 grid grid-cols-7">
                  {weekDays.map((day) => {
                    const key = dateKey(day);
                    const inMonth = isSameMonth(day, month);
                    const holiday = config.extraHolidays.includes(key);
                    // Weekends only: the planning day is a working day here, not greyed out.
                    const closed = weekendDaysOf(config).includes(day.getDay());
                    const sprint = Boolean(report.sprintFirst && report.sprintLast && key >= report.sprintFirst && key <= report.sprintLast);
                    return (
                      <div
                        key={key}
                        className={`vacation-cal-day ${holiday ? "vacation-cal-holiday" : closed ? "vacation-cal-closed" : ""} ${
                          sprint ? "vacation-cal-sprint" : ""
                        } ${inMonth ? "" : "vacation-cal-outside"}`}
                        title={[
                          format(day, "EEE d MMM"),
                          sprint ? "current sprint" : null,
                          holiday ? "public holiday" : closed ? "weekend" : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      >
                        <span className={`vacation-cal-date ${key === todayKey ? "vacation-cal-today" : ""}`}>
                          {format(day, "d")}
                        </span>
                        {holiday ? <span className="truncate text-[9px] font-semibold text-sky-800">Holiday</span> : null}
                        {key === report.sprintFirst ? (
                          <span className="truncate text-[9px] font-semibold text-blue-700">Sprint starts</span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                <div
                  className="pointer-events-none relative grid grid-cols-7 gap-y-0.5 px-px"
                  style={{ paddingTop: `${DAY_LABEL_REM}rem`, gridAutoRows: `${LANE_REM - 0.125}rem` }}
                >
                  {bars.map((bar) => {
                    const person = report.byId.get(bar.personId);
                    if (!person) return null;
                    const dimmed = focusId !== null && focusId !== bar.personId;
                    return (
                      <button
                        key={`${bar.personId}-${bar.startCol}-${bar.lane}`}
                        type="button"
                        className={`vacation-cal-bar ${bar.startsHere ? "ml-1 rounded-l-md" : ""} ${
                          bar.endsHere ? "mr-1 rounded-r-md" : ""
                        } ${dimmed ? "opacity-25" : ""}`}
                        style={{
                          gridColumn: `${bar.startCol + 1} / ${bar.endCol + 2}`,
                          gridRow: bar.lane + 1,
                          backgroundColor: person.color[0],
                          color: person.color[1],
                          boxShadow: `inset 0 0 0 1px ${person.color[2]}55${bar.startsHere ? `, inset 3px 0 0 0 ${person.color[2]}` : ""}`,
                        }}
                        title={`${person.name}: ${person.vacations
                          .filter((range) => range.startDate <= dateKey(weekDays[6]) && range.endDate >= dateKey(weekDays[0]))
                          .map(shortRange)
                          .join(", ")}`}
                        onMouseEnter={() => setFocusId(bar.personId)}
                        onMouseLeave={() => setFocusId(null)}
                        onClick={() => onOpenPerson(bar.personId)}
                      >
                        <span className="truncate">{bar.startsHere ? person.name : `… ${person.name}`}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
        <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200">
          <h4 className="shrink-0 border-b border-slate-200 px-2 py-1 text-xs font-semibold text-slate-900">
            Squad
            <span className="ml-2 font-normal text-slate-500">{report.rows.length}</span>
            <span className="ml-2 font-normal text-slate-400">Point at a name to see only their days off</span>
          </h4>
          {report.rows.length === 0 ? (
            <p className="px-2 py-3 text-xs text-slate-500">No one on this squad yet.</p>
          ) : (
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {report.rows.map((person) => {
                const ranges =
                  person.yearRanges.length === 0
                    ? `No days off in ${report.year}`
                    : person.yearRanges.map(shortRange).join(" · ");
                return (
                  <li key={person.accountId} className="border-b border-slate-100">
                    <button
                      type="button"
                      title={`${person.name} · ${ranges} · ${person.summary.workingDayKeys.length}d · ${person.summary.hoursOff}h`}
                      className={`flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-slate-50 ${
                        focusId === person.accountId ? "bg-slate-50" : ""
                      }`}
                      onMouseEnter={() => setFocusId(person.accountId)}
                      onMouseLeave={() => setFocusId(null)}
                      onFocus={() => setFocusId(person.accountId)}
                      onBlur={() => setFocusId(null)}
                      onClick={() => onOpenPerson(person.accountId)}
                    >
                      <span
                        className="h-3 w-3 shrink-0 rounded-full"
                        style={{ backgroundColor: person.color[0], boxShadow: `inset 0 0 0 2px ${person.color[2]}` }}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium text-slate-900">
                          {person.name}
                          <span className="ml-1 font-normal text-slate-500">{person.team}</span>
                        </span>
                        <span className="block truncate text-[11px] text-slate-500">{ranges}</span>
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
