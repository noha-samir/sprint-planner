"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { eachDayOfInterval, endOfWeek, format, parseISO, startOfWeek } from "date-fns";
import { expandDateRange, summarizeVacationRanges } from "@/lib/planner/personCapacity";
import {
  getSquadPeople,
  getSquadPeopleServer,
  refreshSquadPeople,
  subscribeSquadPeople,
} from "@/lib/planner/squadPeopleClient";
import { dateKey, getSprintSlotCalendarDays, weekendDaysOf } from "@/lib/scheduler/calendar";
import { usePlannerStore } from "@/store/usePlannerStore";
import { SettingsSection } from "@/components/config/SettingsSection";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * Sprint window with public holidays and who is off. Holidays are edited in the form beside this calendar.
 */
export function SprintWindowCalendar() {
  const config = usePlannerStore((state) => state.config);
  const squadId = usePlannerStore((state) => state.activeSquadId);
  const snapshot = useSyncExternalStore(subscribeSquadPeople, getSquadPeople, getSquadPeopleServer);

  useEffect(() => {
    if (squadId) void refreshSquadPeople(squadId);
  }, [squadId]);

  const report = useMemo(() => {
    const slots = getSprintSlotCalendarDays(config);
    const first = slots[0] ?? new Date();
    const last = slots[slots.length - 1] ?? first;
    const days = eachDayOfInterval({
      start: startOfWeek(first, { weekStartsOn: 0 }),
      end: endOfWeek(last, { weekStartsOn: 0 }),
    });
    const slotKeys = new Set(slots.map((day) => dateKey(day)));
    const people = (snapshot.squadId === squadId ? snapshot.body?.people ?? [] : []).filter((person) => !person.borrowed);
    const namesByDay = new Map<string, string[]>();
    for (const person of people) {
      const off = new Set(person.vacations.flatMap((range) => expandDateRange(range.startDate, range.endDate)));
      for (const key of slotKeys) {
        if (!off.has(key)) continue;
        const names = namesByDay.get(key) ?? [];
        names.push(person.name);
        namesByDay.set(key, names);
      }
    }
    const off = people
      .map((person) => ({ person, summary: summarizeVacationRanges(config, person.vacations) }))
      .filter((row) => row.summary.workingDayKeys.length > 0)
      .sort((a, b) => a.person.name.localeCompare(b.person.name));
    return { days, slotKeys, namesByDay, off };
  }, [config, snapshot, squadId]);

  return (
    <SettingsSection
      id="who-is-off"
      icon="🗓️"
      title="Who's off this sprint"
      scope="squad"
      canEdit={false}
      editNote="Days off are added on Vacations or My People; holidays in the shared settings below."
      summary={
        report.off.length === 0
          ? "No one is off on a working day in this sprint."
          : `${report.off.length} ${report.off.length === 1 ? "person" : "people"} off on a working day.`
      }
    >
      <div className="grid grid-cols-7 gap-1">
        {WEEKDAYS.map((label) => (
          <p key={label} className="text-center text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            {label}
          </p>
        ))}
        {report.days.map((day) => {
          const key = dateKey(day);
          const inSprint = report.slotKeys.has(key);
          const holiday = inSprint && config.extraHolidays.includes(key);
          const names = inSprint ? report.namesByDay.get(key) ?? [] : [];
          // Weekends only: the planning day is a working day here, not greyed out.
          const closed = weekendDaysOf(config).includes(day.getDay());
          return (
            <div
              key={key}
              title={names.join(", ")}
              className={`min-h-14 rounded-lg px-1 py-1 ${
                !inSprint
                  ? "bg-transparent"
                  : names.length > 0
                    ? "border border-amber-300 bg-amber-50"
                    : holiday
                      ? "border border-sky-300 bg-sky-50"
                      : closed
                        ? "calendar-day-closed border border-slate-200"
                        : "border border-slate-200 bg-white"
              }`}
            >
              {inSprint ? (
                <>
                  <p className="calendar-day-date text-[11px] font-semibold tabular-nums text-slate-700">{format(day, "d MMM")}</p>
                  {holiday ? <p className="truncate text-[10px] font-semibold text-sky-800">Holiday</p> : null}
                  {names.map((name) => (
                    <p key={name} className="truncate text-[10px] leading-tight text-slate-800">
                      {name}
                    </p>
                  ))}
                </>
              ) : null}
            </div>
          );
        })}
      </div>
      {report.off.length > 0 ? (
        <ul className="grid gap-1 sm:grid-cols-2">
          {report.off.map(({ person, summary }) => (
            <li key={person.accountId} className="flex items-baseline justify-between gap-2 text-xs text-slate-800">
              <span className="min-w-0 truncate font-medium">
                {person.name}
                <span className="ml-1 font-normal text-slate-500">
                  {summary.workingDayKeys.map((day) => format(parseISO(day), "d MMM")).join(", ")}
                </span>
              </span>
              <span className="shrink-0 tabular-nums text-slate-600">
                {summary.workingDayKeys.length}d · {summary.hoursOff}h
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </SettingsSection>
  );
}
