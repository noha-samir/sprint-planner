/**
 * Shared capacity pieces: hour formatting, the usage bar, its legend, the breakdown toggle chip, the step-by-step and
 * day-by-day breakdown (meetings shown on demand), and one person's capacity box.
 */
"use client";

import { Fragment, useState, type ReactNode } from "react";
import { addDays, format, parseISO } from "date-fns";
import { ACTIVITY_WHEN_GROUP_TITLES } from "@/lib/capacity/activities";
import type { ReservedActivityShare } from "@/lib/capacity/capacity";
import { PLANNER_ROLE_LABELS } from "@/lib/capacity/plannerHours";
import type { CapacityDay, HomeCapacityRow } from "@/lib/capacity/squadCapacity";
import { usePlannerStore } from "@/store/usePlannerStore";

/** Hours to one decimal ("2.5 h", "8 h"); anything under 0.05 h shows as "0 h". */
export const formatHours = (hours: number) => {
  const rounded = Math.round(hours * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} h`;
};

/** One bar: reserved, days off and Jira hours against the sprint's available hours; green is what is left, labelled above. */
export function UsageBar({ row }: { row: HomeCapacityRow }) {
  const capacity = row.capacity;
  if (!capacity || capacity.available <= 0) return null;
  const parts = [
    { key: "reserved", hours: capacity.reserved, className: "bg-slate-400", label: "Reserved" },
    { key: "noTask", hours: capacity.noTask, className: "bg-slate-300", label: "Planning day, no story work" },
    { key: "vacation", hours: capacity.vacation, className: "bg-amber-400", label: "Days off" },
    { key: "planner", hours: capacity.planner, className: "bg-violet-400", label: "Planner" },
    { key: "jira", hours: capacity.jira, className: "bg-sky-500", label: "Jira" },
  ];
  const used = parts.reduce((sum, part) => sum + part.hours, 0);
  const scale = Math.max(capacity.available, used);
  const free =
    capacity.overCapacity > 0
      ? { text: `${formatHours(capacity.overCapacity)} over`, className: "text-rose-700" }
      : capacity.vacation >= capacity.available
        ? { text: "Off the whole sprint", className: "text-amber-700" }
        : capacity.remaining >= 0.05
          ? { text: `${formatHours(capacity.remaining)} free`, className: "text-emerald-700" }
          : { text: "No time free", className: "text-rose-700" };
  return (
    <div className="flex w-full flex-col gap-0.5">
      <span className={`self-end text-[11px] font-semibold leading-none ${free.className}`}>{free.text}</span>
      <div
        className="flex h-2 w-full overflow-hidden rounded-full bg-emerald-100"
        role="img"
        aria-label={`Reserved ${capacity.reserved} h, planning day with no story work ${capacity.noTask} h, days off ${capacity.vacation} h, planner ${capacity.planner} h, Jira ${capacity.jira} h, left ${capacity.remaining} h of ${capacity.available} h`}
      >
        {parts.map((part) =>
          part.hours > 0 ? (
            <span
              key={part.key}
              className={part.className}
              style={{ width: `${(part.hours / scale) * 100}%` }}
              title={`${part.label}: ${formatHours(part.hours)}`}
            />
          ) : null,
        )}
      </div>
    </div>
  );
}

/** Colour key for the usage bar. */
export function UsageLegend() {
  return (
    <span className="flex flex-wrap items-center gap-3 text-[12px] text-slate-500">
      <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded bg-slate-400" /> Reserved</span>
      <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded bg-slate-300" /> Planning day</span>
      <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded bg-amber-400" /> Days off</span>
      <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded bg-violet-400" /> Planner</span>
      <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded bg-sky-500" /> Jira</span>
      <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded bg-emerald-100 ring-1 ring-emerald-300" /> Left</span>
    </span>
  );
}

/** Hours as "2 h 15 m", "45 m" or "8 h" (to the minute). */
export const formatDuration = (hours: number) => {
  const minutes = Math.round(hours * 60);
  const whole = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (whole === 0) return rest === 0 ? "0 h" : `${rest} m`;
  return rest === 0 ? `${whole} h` : `${whole} h ${rest} m`;
};

/** A date key (yyyy-MM-dd) as "Sun 13 Dec". */
const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** When an activity happens for this person, in words. */
const activityTiming = (share: ReservedActivityShare): string => {
  if (share.daysWorked === 0) return share.days === 1 ? "off that day" : "off all those days";
  if (share.date && share.when !== "dailyExceptPlanning" && share.when !== "spread") return dayLabel(share.date);
  if (share.when === "personDay") {
    // A manager's per-team-member hours: one 1-1 on each member's day.
    const off = share.days - share.daysWorked;
    return off > 0 && share.droppedForDaysOff > 0
      ? `on the team's 1-1 days (${plural(share.days, "day")}), less ${formatDuration(share.droppedForDaysOff)} for ${plural(off, "day")} off`
      : `on the team's 1-1 days (${plural(share.days, "day")})`;
  }
  if (share.when === "dailyExceptPlanning") {
    return `${formatDuration(share.hours / share.days)} a day × ${plural(share.daysWorked, "day")}`;
  }
  // Spread: the sprint's hours shared over the days; days off take their share away.
  const daysOff = share.days - share.daysWorked;
  return daysOff > 0 && share.droppedForDaysOff > 0
    ? `${formatDuration(share.hours)} over ${plural(share.days, "day")}, less ${formatDuration(share.droppedForDaysOff)} for ${plural(daysOff, "day")} off`
    : `${formatDuration(share.hours)} over ${plural(share.days, "day")}`;
};

/** What a day holds, in words: its own activities (planning day, last day) and the daily meetings. */
const dayContents = (day: CapacityDay): string => {
  if (day.off) return day.planning || day.noTask ? "Day off (planning day)" : day.last ? "Day off (last day)" : "Day off";
  // The planning day, the last day, one-day and 1-1-day activities name their own activities; the rest is the daily
  // share.
  const own = day.activities.filter(
    (item) =>
      (item.when === "planningDay" && day.planning) ||
      (item.when === "lastDay" && day.last) ||
      item.when === "oneDay" ||
      item.when === "personDay",
  );
  const daily = day.activities.length > own.length;
  const parts = [...own.map((item) => item.name), ...(daily ? [own.length > 0 ? "daily meetings" : "Daily meetings"] : [])];
  const text = parts.length > 0 ? parts.join(", ") : "No meetings";
  return day.noTask ? `${text} · planning day, no story work` : text;
};

/** A small chevron that points down, and up when `open`. */
export function Chevron({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 12 12" className={`h-3 w-3 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden>
      <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The hours chip that opens or closes a person's breakdown (rounded, with a turning chevron).
 * @param open - Whether the breakdown is showing.
 */
export function BreakdownToggle({ open, hours, onClick }: { open: boolean; hours: number; onClick: () => void }) {
  return (
    <button
      type="button"
      className="breakdown-chip"
      aria-expanded={open}
      title={open ? "Hide the hours step by step and day by day" : "Show the hours step by step and day by day"}
      onClick={onClick}
    >
      {formatHours(hours)}
      <Chevron open={open} />
    </button>
  );
}

/** One line of the step-by-step ledger: sign, colour swatch, label (detail under it) and the hours. */
function LedgerLine({
  sign,
  swatch,
  label,
  detail,
  value,
  valueClass = "text-slate-900",
  total = false,
  action,
}: {
  /** "−" for what is taken away, "=" for a subtotal, "" for the start. */
  sign: string;
  swatch?: string;
  label: string;
  detail?: string;
  value: string;
  valueClass?: string;
  total?: boolean;
  action?: ReactNode;
}) {
  return (
    <div
      className={`grid grid-cols-[1rem_minmax(0,1fr)_auto] items-start gap-x-2 px-1.5 py-1 ${
        sign === "=" ? "border-t border-slate-200" : ""
      } ${total ? "mt-1 rounded-md border-t-0 bg-slate-500/10 py-1.5 text-[13px]" : ""}`}
    >
      <span className="text-center font-bold leading-5 text-slate-400" aria-hidden>
        {sign}
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-1.5 leading-5">
          {swatch ? <span className={`h-2.5 w-2.5 shrink-0 rounded-sm ${swatch}`} aria-hidden /> : null}
          <span className={`text-slate-800 ${total || sign === "=" ? "font-bold" : "font-semibold"}`}>{label}</span>
          {action}
        </div>
        {detail ? <p className="text-[11px] leading-4 text-slate-500">{detail}</p> : null}
      </div>
      <span className={`whitespace-nowrap leading-5 tabular-nums ${total ? "font-bold" : "font-semibold"} ${valueClass}`}>{value}</span>
    </div>
  );
}

/** Small label on a day of the day-by-day list. */
function DayBadge({ tone, children }: { tone: "amber" | "slate" | "rose" | "violet"; children: ReactNode }) {
  const toneClass = {
    amber: "bg-amber-500/15 text-amber-800",
    slate: "bg-slate-500/15 text-slate-700",
    rose: "bg-rose-500/15 text-rose-800",
    violet: "bg-violet-500/15 text-violet-800",
  }[tone];
  return <span className={`rounded px-1 py-px text-[10px] font-semibold leading-none ${toneClass}`}>{children}</span>;
}

/** The calendar days between two working days (weekends and public holidays), as date keys. */
const daysBetween = (from: string, to: string): string[] => {
  const days: string[] = [];
  for (let day = addDays(parseISO(from), 1); format(day, "yyyy-MM-dd") < to; day = addDays(day, 1)) {
    days.push(format(day, "yyyy-MM-dd"));
    if (days.length > 31) break;
  }
  return days;
};

/** "Weekend · Fri 18 – Sat 19 Dec" for the days between two working days. */
const gapLabel = (days: string[], holidays: readonly string[]): string => {
  const holidayCount = days.filter((day) => holidays.includes(day)).length;
  const kind = holidayCount === 0 ? "Weekend" : holidayCount === days.length ? "Public holiday" : "Weekend and public holiday";
  const range = days.length === 1 ? dayLabel(days[0]) : `${dayLabel(days[0])} – ${dayLabel(days[days.length - 1])}`;
  return `${kind} · ${range}`;
};

/**
 * One person's sprint, step by step (sprint → days off → days worked → meetings → tasks → hours left) and day by day
 * (each working day's meetings and the hours left for tasks, with the weekends between). Meetings on a day off are not
 * counted: the day itself counts once, under Days off. "Show meetings" lists each meeting and each day's meetings.
 */
export function CapacityBreakdown({ row }: { row: HomeCapacityRow }) {
  const [showMeetings, setShowMeetings] = useState(false);
  const holidays = usePlannerStore((state) => state.config.extraHolidays);
  const capacity = row.capacity;
  if (!capacity) {
    return <p className="text-[12px] text-slate-500">Set a level in Access Control to see this person&apos;s hours.</p>;
  }
  const daysOff = row.days.filter((day) => day.off);
  const worked = row.days.length - daysOff.length;
  const hoursPerDay = row.days[0]?.hours ?? 0;
  const lentTotal = row.lent.reduce((sum, item) => sum + item.hours, 0);
  // Free for tasks = days worked minus meetings and the planning days (a day whose meetings overrun it takes from
  // the others).
  const freeTotal = capacity.available - capacity.vacation - capacity.reserved - capacity.noTask;
  const tasksTotal = capacity.planner + capacity.jira;
  const over = capacity.overCapacity > 0;
  const leftClass = over || capacity.remaining <= 0 ? "text-rose-700" : "text-emerald-700";
  const dayColumns = showMeetings ? 5 : 3;
  return (
    <div className="@container text-[12px]" aria-label={`Hours of ${row.name}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-slate-600">
          How <span className="font-semibold text-slate-800">{row.name}</span>&apos;s sprint hours add up
        </p>
        <button
          type="button"
          className="breakdown-chip"
          aria-pressed={showMeetings}
          onClick={() => setShowMeetings((value) => !value)}
        >
          {showMeetings ? "Hide meetings" : "Show meetings"}
          <Chevron open={showMeetings} />
        </button>
      </div>
      <div className="grid gap-3 @2xl:grid-cols-2">
        <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-2" aria-label="Step by step">
          <h4 className="mb-1 px-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">Step by step</h4>
          <LedgerLine
            sign=""
            swatch="bg-slate-200 ring-1 ring-slate-300"
            label="Sprint"
            detail={`${plural(row.days.length, "working day")} × ${formatDuration(hoursPerDay)}`}
            value={formatDuration(capacity.available)}
          />
          <LedgerLine
            sign="−"
            swatch="bg-amber-400"
            label="Days off"
            detail={daysOff.length > 0 ? `${plural(daysOff.length, "day")}: ${daysOff.map((day) => dayLabel(day.date)).join(", ")}` : "none"}
            value={formatDuration(capacity.vacation)}
            valueClass="text-amber-700"
          />
          <LedgerLine sign="=" label="Works" detail={plural(worked, "day")} value={formatDuration(capacity.available - capacity.vacation)} />
          <LedgerLine
            sign="−"
            swatch="bg-slate-400"
            label="Meetings & rituals"
            detail={
              showMeetings || row.reservedBreakdown.length === 0
                ? undefined
                : `${row.reservedBreakdown.length} ${row.reservedBreakdown.length === 1 ? "activity" : "activities"} (Show meetings lists them)`
            }
            value={formatDuration(capacity.reserved)}
            valueClass="text-slate-700"
          />
          {showMeetings && row.reservedBreakdown.length > 0 ? (
            <ul className="mb-1 ml-7 space-y-0.5 border-l-2 border-slate-200 pl-2" aria-label="Meetings and rituals">
              {row.reservedBreakdown.map((share, index) => {
                const skipped = share.daysWorked === 0;
                const newGroup = index === 0 || row.reservedBreakdown[index - 1].when !== share.when;
                const groupHours = row.reservedBreakdown
                  .filter((item) => item.when === share.when)
                  .reduce((sum, item) => sum + item.counted, 0);
                return (
                  <Fragment key={share.name}>
                    {newGroup ? (
                      <li
                        className={`when-tone-head when-tone-${share.when} flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 ${
                          index > 0 ? "mt-1.5" : ""
                        }`}
                        aria-hidden
                      >
                        <span className="when-tone-dot" />
                        <span className="uppercase tracking-wide">{ACTIVITY_WHEN_GROUP_TITLES[share.when]}</span>
                        <span className="flex-1" />
                        <span className="tabular-nums">{formatDuration(groupHours)}</span>
                      </li>
                    ) : null}
                    <li className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 px-1.5 ${skipped ? "text-slate-400" : "text-slate-700"}`}>
                      <span className="min-w-0">
                        <span className={skipped ? "line-through" : "font-medium"}>{share.name}</span>
                        <span className="block text-[11px] leading-4 text-slate-500">{activityTiming(share)}</span>
                      </span>
                      <span className="tabular-nums">{skipped ? "—" : formatDuration(share.counted)}</span>
                    </li>
                  </Fragment>
                );
              })}
            </ul>
          ) : null}
          {capacity.noTask > 0 ? (
            <LedgerLine
              sign="−"
              swatch="bg-slate-300"
              label="Planning day, no story work"
              detail="what meetings leave on it"
              value={formatDuration(capacity.noTask)}
              valueClass="text-slate-700"
            />
          ) : null}
          <LedgerLine
            sign="−"
            swatch="bg-violet-400"
            label="Tasks from the planner"
            detail={row.jiraIgnored ? "not counted for managers" : "stories not in Jira yet"}
            value={row.jiraIgnored ? "—" : formatDuration(capacity.planner)}
            valueClass="text-violet-700"
          />
          {row.plannerStories.length > 0 ? (
            <ul className="mb-1 ml-7 space-y-0.5 border-l-2 border-violet-200 pl-2" aria-label="Stories from the planner">
              {row.plannerStories.map((story) => (
                <li key={`${story.taskId}-${story.role}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 px-1.5 text-slate-700">
                  <span className="min-w-0 truncate" title={story.storyName}>
                    {story.storyKey ? <span className="text-slate-500">{story.storyKey} </span> : null}
                    {story.storyName || "Untitled story"}
                    <span className="text-slate-500"> · {PLANNER_ROLE_LABELS[story.role]}</span>
                  </span>
                  <span className="tabular-nums">{formatDuration(story.hours)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <LedgerLine
            sign="−"
            swatch="bg-sky-500"
            label="Tasks from Jira"
            detail={
              row.jiraIgnored
                ? "not counted for managers"
                : lentTotal > 0
                  ? `last Jira read, incl. ${formatDuration(lentTotal)} on other squads`
                  : "last Jira read"
            }
            value={row.jiraIgnored ? "—" : formatDuration(capacity.jira)}
            valueClass="text-sky-700"
          />
          <LedgerLine
            sign="="
            total
            swatch={over || capacity.remaining <= 0 ? "bg-rose-500" : "bg-emerald-400"}
            label={over ? "Over by" : "Hours left"}
            value={formatDuration(over ? capacity.overCapacity : capacity.remaining)}
            valueClass={leftClass}
          />
        </section>
        <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-2" aria-label="Day by day">
          <h4 className="mb-1 px-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">Day by day</h4>
          <table className="w-full">
            <thead className="text-[11px] text-slate-500">
              <tr>
                <th className="px-1 py-0.5 text-left font-medium">Day</th>
                {showMeetings ? (
                  <>
                    <th className="hidden px-1 py-0.5 text-left font-medium @md:table-cell">What&apos;s on</th>
                    <th className="px-1 py-0.5 text-right font-medium">Meetings</th>
                  </>
                ) : null}
                <th className="px-1 py-0.5 text-left font-medium">
                  <span className="sr-only">Meetings and free time</span>
                </th>
                <th className="px-1 py-0.5 text-right font-medium">Free for tasks</th>
              </tr>
            </thead>
            <tbody>
              {row.days.map((day, index) => {
                const gap = index > 0 ? daysBetween(row.days[index - 1].date, day.date) : [];
                const date = parseISO(day.date);
                const oneToOne = !day.off && day.activities.some((item) => item.when === "personDay");
                const meetingShare = day.hours > 0 ? Math.min(100, (day.meetings / day.hours) * 100) : 0;
                return (
                  <Fragment key={day.date}>
                    {gap.length > 0 ? (
                      <tr aria-label={gapLabel(gap, holidays)}>
                        <td colSpan={dayColumns} className="calendar-day-closed px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                          {gapLabel(gap, holidays)}
                        </td>
                      </tr>
                    ) : null}
                    <tr
                      className={`border-t border-slate-100 ${day.off ? "bg-amber-500/10" : ""}`}
                      title={[dayContents(day), ...day.activities.map((item) => `${item.name}: ${formatDuration(item.hours)}`)].join("\n")}
                    >
                      <td className="px-1 py-1">
                        <span className="flex flex-wrap items-center gap-1">
                          <span className="whitespace-nowrap">
                            <span className="inline-block w-8 font-semibold text-slate-800">{format(date, "EEE")}</span>
                            <span className="text-slate-600">{format(date, "d MMM")}</span>
                          </span>
                          {day.off ? <DayBadge tone="amber">Day off</DayBadge> : null}
                          {day.planning || day.noTask ? <DayBadge tone="slate">Planning</DayBadge> : null}
                          {day.last ? <DayBadge tone="rose">Last day</DayBadge> : null}
                          {oneToOne ? <DayBadge tone="violet">1-1</DayBadge> : null}
                        </span>
                      </td>
                      {showMeetings ? (
                        <>
                          <td className={`hidden px-1 py-1 @md:table-cell ${day.off ? "text-amber-800" : "text-slate-600"}`}>
                            {dayContents(day)}
                          </td>
                          <td className="whitespace-nowrap px-1 py-1 text-right tabular-nums text-slate-600">
                            {day.off || day.meetings <= 0 ? "—" : formatDuration(day.meetings)}
                          </td>
                        </>
                      ) : null}
                      <td className={`px-1 py-1 ${showMeetings ? "w-14" : "w-24"}`}>
                        <span
                          className={`flex h-2 w-full overflow-hidden rounded-full ${
                            day.off ? "bg-amber-300" : day.noTask ? "bg-slate-300" : "bg-emerald-400"
                          }`}
                          aria-hidden
                        >
                          {day.off ? null : <span className="bg-slate-500/70" style={{ width: `${meetingShare}%` }} />}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-1 py-1 text-right">
                        {day.off ? (
                          <span className="text-amber-800">Off</span>
                        ) : day.noTask ? (
                          <span className="text-slate-500">No story work</span>
                        ) : (
                          <span className={`font-semibold tabular-nums ${day.free > 0 ? "text-emerald-700" : "text-rose-700"}`}>
                            {formatDuration(day.free)}
                          </span>
                        )}
                      </td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <div className="mt-2 space-y-1 border-t border-slate-200 pt-2">
            <div className="flex items-baseline justify-between gap-2 px-1">
              <span className="font-bold text-slate-800">Free for tasks in the sprint</span>
              <span className="font-bold tabular-nums text-emerald-700">{formatDuration(freeTotal)}</span>
            </div>
            {row.jiraIgnored ? (
              <p className="px-1 text-slate-500">Task hours aren&apos;t counted for managers, so these free hours stay free.</p>
            ) : (
              <p className="rounded-md bg-slate-500/10 px-2 py-1.5 font-medium text-slate-700" aria-label="Free minus tasks">
                Free {formatDuration(freeTotal)} − tasks {formatDuration(tasksTotal)}
                <span className="font-normal text-slate-500">
                  {" "}
                  (planner {formatDuration(capacity.planner)} + Jira {formatDuration(capacity.jira)})
                </span>{" "}
                ={" "}
                <span className={`font-bold ${leftClass}`}>
                  {over ? `over by ${formatDuration(capacity.overCapacity)}` : `${formatDuration(capacity.remaining)} left`}
                </span>
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, tone = "plain", title }: { label: ReactNode; value: string; tone?: "plain" | "good" | "danger"; title?: string }) {
  const valueClass = tone === "good" ? "text-emerald-700" : tone === "danger" ? "text-rose-700" : "text-slate-900";
  return (
    <div className="min-w-0 rounded-md border border-white/50 bg-white/70 px-1.5 py-1" title={title}>
      <div className="truncate text-[9px] font-semibold text-slate-600">{label}</div>
      <div className={`text-[12px] font-bold tabular-nums ${valueClass}`}>{value}</div>
    </div>
  );
}

/**
 * One person's sprint capacity: the usage bar, then reserved, days off, Jira and what is left, with the red flag and
 * over-capacity hours. People without a level show a "needs a level" note instead.
 * @param onHow - Opens the explanation of the numbers.
 */
export function PersonCapacityBox({ row, onHow }: { row: HomeCapacityRow | null | undefined; onHow?: () => void }) {
  const [showReserved, setShowReserved] = useState(false);
  const how = onHow ? (
    <button
      type="button"
      className="text-[10px] font-semibold text-blue-800 underline"
      onClick={(event) => {
        event.stopPropagation();
        onHow();
      }}
    >
      How?
    </button>
  ) : null;
  if (!row) {
    return <p className="text-[11px] text-slate-500">Capacity loading…</p>;
  }
  const capacity = row.capacity;
  if (!capacity) {
    return (
      <div className="flex items-center justify-between gap-2">
        <span
          className="rounded bg-amber-100 px-1.5 py-px text-[11px] font-medium text-amber-800"
          title="Not counted until a level is set in Access Control"
        >
          Needs a level
        </span>
        {how}
      </div>
    );
  }
  const lentTotal = row.lent.reduce((sum, item) => sum + item.hours, 0);
  return (
    <div className="space-y-1" aria-label={capacity.flagged ? `${row.name}: no hours left` : undefined}>
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className={`font-semibold ${capacity.flagged ? "text-rose-700" : "text-emerald-700"}`}>
          {capacity.flagged ? <span title="No hours left">🚩 </span> : null}
          {formatHours(capacity.remaining)} left
          <span className="font-normal text-slate-500"> of {formatHours(capacity.available)}</span>
        </span>
        <span className="flex items-center gap-2">
          {capacity.overCapacity > 0 ? (
            <span className="tag bg-rose-100 text-[10px] font-semibold text-rose-800">
              Over +{formatHours(capacity.overCapacity)}
            </span>
          ) : null}
          {how}
        </span>
      </div>
      <UsageBar row={row} />
      <div className="grid grid-cols-4 gap-1">
        <button
          type="button"
          className={`min-w-0 rounded-md text-left hover:ring-2 hover:ring-blue-200 ${showReserved ? "ring-2 ring-blue-300" : ""}`}
          aria-expanded={showReserved}
          title={showReserved ? "Hide the hours step by step and day by day" : "Show the hours step by step and day by day"}
          onClick={(event) => {
            event.stopPropagation();
            setShowReserved((open) => !open);
          }}
        >
          <Stat
            label={
              <span className="flex items-center justify-between gap-1 text-blue-800">
                Reserved <Chevron open={showReserved} />
              </span>
            }
            value={formatHours(capacity.reserved)}
          />
        </button>
        <Stat label="Days off" value={formatHours(capacity.vacation)} />
        {row.jiraIgnored ? (
          <>
            <Stat label="Planner" value="—" title="Not counted for managers" />
            <Stat label="Jira" value="—" title="Not counted for managers" />
          </>
        ) : (
          <>
            <Stat label="Planner" value={formatHours(capacity.planner)} title="Planner estimates of stories not in Jira yet" />
            <Stat
              label={lentTotal > 0 ? `Jira (lent ${formatHours(lentTotal)})` : "Jira"}
              value={formatHours(capacity.jira)}
              title={lentTotal > 0 ? `Includes ${formatHours(lentTotal)} on squads that borrow this person` : "From the last Jira read"}
            />
          </>
        )}
      </div>
      {showReserved ? (
        <div className="rounded-md border border-slate-200 bg-white px-2 py-1" onClick={(event) => event.stopPropagation()}>
          <CapacityBreakdown row={row} />
        </div>
      ) : null}
    </div>
  );
}
