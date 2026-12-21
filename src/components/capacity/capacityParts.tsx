/** Shared capacity pieces: hour formatting, the usage bar, its legend, the step-by-step and day-by-day breakdown, and one person's capacity box. */
"use client";

import { Fragment, useState } from "react";
import { ACTIVITY_WHEN_GROUP_TITLES } from "@/lib/capacity/activities";
import type { ReservedActivityShare } from "@/lib/capacity/capacity";
import { PLANNER_ROLE_LABELS } from "@/lib/capacity/plannerHours";
import type { CapacityDay, HomeCapacityRow } from "@/lib/capacity/squadCapacity";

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

/** One line of the step-by-step list: label, detail, a dotted leader, and the hours. */
function StepLine({
  label,
  detail,
  value,
  valueClass = "text-slate-900",
  strong = false,
}: {
  label: string;
  detail?: string;
  value: string;
  valueClass?: string;
  strong?: boolean;
}) {
  return (
    <div className={`flex items-baseline gap-2 py-0.5 ${strong ? "mt-0.5 border-t border-slate-300 pt-1 text-[12px]" : ""}`}>
      <span className={`shrink-0 text-slate-800 ${strong ? "font-bold" : "font-semibold"}`}>{label}</span>
      {detail ? (
        <span className="min-w-0 truncate text-slate-500" title={detail}>
          {detail}
        </span>
      ) : null}
      <span className="min-w-4 flex-1 border-b border-dotted border-slate-300" aria-hidden />
      <span className={`shrink-0 tabular-nums ${strong ? "font-bold" : "font-semibold"} ${valueClass}`}>{value}</span>
    </div>
  );
}

/**
 * One person's sprint, step by step (sprint → days off → days worked → meetings → Jira → hours left) and day by day
 * (each working day's meetings and the hours left for tasks). Meetings on a day off are not counted: the day
 * itself counts once, under Days off.
 */
export function CapacityBreakdown({ row }: { row: HomeCapacityRow }) {
  const capacity = row.capacity;
  if (!capacity) {
    return <p className="text-[11px] text-slate-500">Set a level in Access Control to see this person&apos;s hours.</p>;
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
  return (
    <div className="@container text-[11px]" aria-label={`Hours of ${row.name}`}>
      <div className="grid gap-x-6 gap-y-3 @2xl:grid-cols-2">
        <section className="min-w-0" aria-label="Step by step">
          <h4 className="mb-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">Step by step</h4>
          <StepLine
            label="Sprint"
            detail={`${plural(row.days.length, "working day")} × ${formatDuration(hoursPerDay)}`}
            value={formatDuration(capacity.available)}
          />
          <StepLine
            label="Days off"
            detail={daysOff.length > 0 ? `${plural(daysOff.length, "day")}: ${daysOff.map((day) => dayLabel(day.date)).join(", ")}` : "none"}
            value={formatDuration(capacity.vacation)}
            valueClass="text-amber-700"
          />
          <StepLine label="Works" detail={plural(worked, "day")} value={formatDuration(capacity.available - capacity.vacation)} />
          <StepLine label="Meetings & rituals" value={formatDuration(capacity.reserved)} valueClass="text-slate-600" />
          {row.reservedBreakdown.length > 0 ? (
            <ul className="mb-0.5 ml-1 border-l-2 border-slate-200 pl-2" aria-label="Meetings and rituals">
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
                        className={`flex items-baseline gap-2 text-[10px] font-semibold text-slate-500 ${index > 0 ? "mt-1" : ""}`}
                        aria-hidden
                      >
                        <span className="uppercase tracking-wide">{ACTIVITY_WHEN_GROUP_TITLES[share.when]}</span>
                        <span className="flex-1" />
                        <span className="tabular-nums">{formatDuration(groupHours)}</span>
                      </li>
                    ) : null}
                    <li className={`flex items-baseline gap-2 ${skipped ? "text-slate-400" : "text-slate-700"}`}>
                      <span className={`shrink-0 ${skipped ? "line-through" : ""}`}>{share.name}</span>
                      <span className="min-w-0 truncate text-slate-400" title={activityTiming(share)}>
                        {activityTiming(share)}
                      </span>
                      <span className="min-w-4 flex-1 border-b border-dotted border-slate-200" aria-hidden />
                      <span className="shrink-0 tabular-nums">{skipped ? "—" : formatDuration(share.counted)}</span>
                    </li>
                  </Fragment>
                );
              })}
            </ul>
          ) : null}
          {capacity.noTask > 0 ? (
            <StepLine
              label="Planning day, no story work"
              detail="what meetings leave on it"
              value={formatDuration(capacity.noTask)}
              valueClass="text-slate-600"
            />
          ) : null}
          <StepLine
            label="Tasks from the planner"
            detail={row.jiraIgnored ? "not counted for managers" : "stories not in Jira yet"}
            value={row.jiraIgnored ? "—" : formatDuration(capacity.planner)}
            valueClass="text-violet-700"
          />
          {row.plannerStories.length > 0 ? (
            <ul className="mb-0.5 ml-1 border-l-2 border-violet-200 pl-2" aria-label="Stories from the planner">
              {row.plannerStories.map((story) => (
                <li key={`${story.taskId}-${story.role}`} className="flex items-baseline gap-2 text-slate-700">
                  <span className="min-w-0 truncate" title={story.storyName}>
                    {story.storyKey ? <span className="text-slate-400">{story.storyKey} </span> : null}
                    {story.storyName || "Untitled story"}
                  </span>
                  <span className="shrink-0 text-slate-400">{PLANNER_ROLE_LABELS[story.role]}</span>
                  <span className="flex-1" aria-hidden />
                  <span className="shrink-0 tabular-nums">{formatDuration(story.hours)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <StepLine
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
          <StepLine
            strong
            label={over ? "Over by" : "Hours left"}
            value={formatDuration(over ? capacity.overCapacity : capacity.remaining)}
            valueClass={over || capacity.remaining <= 0 ? "text-rose-700" : "text-emerald-700"}
          />
        </section>
        <section className="min-w-0" aria-label="Day by day">
          <h4 className="mb-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">Day by day</h4>
          <table className="w-full">
            <thead className="text-slate-500">
              <tr>
                <th className="py-0.5 pr-2 text-left font-medium">Day</th>
                <th className="hidden py-0.5 pr-2 text-left font-medium @md:table-cell">What&apos;s on</th>
                <th className="py-0.5 pr-2 text-right font-medium">Meetings</th>
                <th className="py-0.5 text-right font-medium">Free for tasks</th>
              </tr>
            </thead>
            <tbody>
              {row.days.map((day) => (
                <tr
                  key={day.date}
                  className={`border-t border-slate-100 ${day.off ? "bg-amber-500/10 text-amber-800" : ""}`}
                  title={[dayContents(day), ...day.activities.map((item) => `${item.name}: ${formatDuration(item.hours)}`)].join("\n")}
                >
                  <td className="whitespace-nowrap py-0.5 pr-2 font-medium">{dayLabel(day.date)}</td>
                  <td className={`hidden py-0.5 pr-2 @md:table-cell ${day.off ? "" : "text-slate-600"}`}>{dayContents(day)}</td>
                  <td className="py-0.5 pr-2 text-right tabular-nums text-slate-600">
                    {day.off || day.meetings <= 0 ? "—" : formatDuration(day.meetings)}
                  </td>
                  <td className="py-0.5 text-right">
                    {day.off || day.noTask ? (
                      <span className="text-slate-400">{day.noTask && !day.off ? "no tasks" : "—"}</span>
                    ) : (
                      <span className="inline-flex items-center justify-end gap-1.5">
                        <span className="flex h-1.5 w-10 overflow-hidden rounded-full bg-emerald-400" aria-hidden>
                          <span className="bg-slate-400" style={{ width: `${Math.min(100, (day.meetings / (day.hours || 1)) * 100)}%` }} />
                        </span>
                        <span className={`w-14 font-semibold tabular-nums ${day.free > 0 ? "text-emerald-700" : "text-rose-700"}`}>
                          {formatDuration(day.free)}
                        </span>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <StepLine strong label="Free for tasks in the sprint" value={formatDuration(freeTotal)} valueClass="text-emerald-700" />
          {row.jiraIgnored ? (
            <p className="mt-0.5 text-slate-500">Task hours aren&apos;t counted for managers, so these free hours stay free.</p>
          ) : (
            <p className="mt-1 rounded-md bg-slate-50 px-2 py-1 font-medium text-slate-700" aria-label="Free minus tasks">
              Free {formatDuration(freeTotal)} − tasks {formatDuration(tasksTotal)}
              <span className="font-normal text-slate-500">
                {" "}
                (planner {formatDuration(capacity.planner)} + Jira {formatDuration(capacity.jira)})
              </span>{" "}
              ={" "}
              <span className={over || capacity.remaining <= 0 ? "text-rose-700" : "text-emerald-700"}>
                {over ? `over by ${formatDuration(capacity.overCapacity)}` : `${formatDuration(capacity.remaining)} left`}
              </span>
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, tone = "plain", title }: { label: string; value: string; tone?: "plain" | "good" | "danger"; title?: string }) {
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
          className="min-w-0 rounded-md text-left hover:ring-2 hover:ring-blue-200"
          aria-expanded={showReserved}
          title="Show the hours step by step and day by day"
          onClick={(event) => {
            event.stopPropagation();
            setShowReserved((open) => !open);
          }}
        >
          <Stat label={showReserved ? "Reserved ▴" : "Reserved ▾"} value={formatHours(capacity.reserved)} />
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
