"use client";

/**
 * Capacity page: each home person's sprint hours (reserved activities, days off and Jira sub-task estimates,
 * with hours lent to other squads), what is left for story work, and a red flag when nothing is left.
 */
import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { format, parseISO } from "date-fns";
import { PersonTitleTag } from "@/components/common/PersonTitleTag";
import { PersonVacationDialog } from "@/components/resources/PersonVacationDialog";
import { useCanEditVacation } from "@/components/resources/useCanEditVacation";
import { ACTIVITY_TRACK_LABELS, CAPACITY_LEVEL_LABELS } from "@/lib/capacity/activities";
import { BreakdownToggle, formatHours, CapacityBreakdown, UsageBar, UsageLegend } from "@/components/capacity/capacityParts";
import { OneToOneDaysPanel } from "@/components/capacity/OneToOneDaysPanel";
import { useSquadCapacity } from "@/components/capacity/useSquadCapacity";
import { useDaysPastSprintEnd } from "@/components/tasks/useDaysPastSprintEnd";
import { daysOffAfterSprint } from "@/lib/capacity/squadCapacity";
import { sessionCapabilities } from "@/lib/access/control";
import { isVacationWorkingDay } from "@/lib/planner/personCapacity";
import { refreshSquadPeople } from "@/lib/planner/squadPeopleClient";

const formatDay = (value: string) => {
  const parsed = parseISO(value);
  return Number.isNaN(parsed.getTime()) ? value : format(parsed, "EEE d MMM");
};

const formatTime = (value: string) => {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : format(parsed, "d MMM, HH:mm");
};

/** A squad total tile. */
function Tile({ label, value, tone = "plain", hint }: { label: string; value: string; tone?: "plain" | "danger"; hint?: string }) {
  return (
    <div
      className={`rounded-xl border px-3 py-2 ${tone === "danger" ? "border-rose-300 bg-rose-50" : "border-slate-200 bg-white"}`}
      title={hint}
    >
      <p className={`text-[12px] font-medium ${tone === "danger" ? "text-rose-700" : "text-slate-500"}`}>{label}</p>
      <p className={`text-lg font-semibold ${tone === "danger" ? "text-rose-800" : "text-slate-900"}`}>{value}</p>
    </div>
  );
}

/** The Capacity page for the open squad. */
export function CapacityView() {
  const {
    activeSquadId,
    config,
    peopleBody,
    sprint,
    capacity,
    oneToOneActivityNames,
    jira,
    jiraError,
    refreshing,
    refresh,
    settingsError,
  } = useSquadCapacity();
  const canEditVacationFor = useCanEditVacation();
  const { data: session } = useSession();
  // 1-1 days: the squad's EM or a super admin (the people listed are this squad's home people).
  const canEditOneToOneDays = Boolean(sessionCapabilities(session, activeSquadId)?.canManageSprintLifecycle);
  const squadHeaders = useMemo((): Record<string, string> => (activeSquadId ? { "x-squad-id": activeSquadId } : {}), [activeSquadId]);
  const [vacationAccountId, setVacationAccountId] = useState<string | null>(null);
  const [openReservedId, setOpenReservedId] = useState<string | null>(null);
  const daysPastSprintEnd = useDaysPastSprintEnd();

  const vacationPerson = peopleBody?.people.find((person) => person.accountId === vacationAccountId && !person.borrowed) ?? null;
  const firstDay = sprint.workingDays[0];
  const lastDay = sprint.workingDays[sprint.workingDays.length - 1];

  return (
    <main className="relative mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col gap-3 overflow-auto pb-6">
      <section className="squad-panel space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-slate-900">Capacity</h1>
            <p className="text-[13px] text-slate-500">
              {firstDay && lastDay ? `${formatDay(firstDay)} – ${formatDay(lastDay)} · ` : ""}
              {sprint.workingDays.length} working days × {sprint.hoursPerDay} h ={" "}
              {sprint.workingDays.length * sprint.hoursPerDay} h per person
              {sprint.noTaskDays && sprint.noTaskDays.length > 0
                ? ` · planning on ${sprint.noTaskDays.map((day) => formatDay(day)).join(" and ")}`
                : sprint.planningDay
                  ? ` · planning on ${formatDay(sprint.planningDay)}`
                  : ""}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <button type="button" className="btn-secondary" disabled={refreshing || !activeSquadId} onClick={() => void refresh()}>
              {refreshing ? "Reading Jira…" : "Refresh from Jira"}
            </button>
            <p className="text-[12px] text-slate-500">
              {jira?.hours
                ? `Jira read ${formatTime(jira.hours.fetchedAt)} · ${jira.hours.subtaskCount} issues`
                : refreshing
                  ? "Reading the open sprint…"
                  : "Jira not read yet"}
            </p>
            {jira?.lent.length ? (
              <p className="text-[12px] text-slate-500" title={jira.lent.map((squad) => `${squad.squadName}: ${squad.fetchedAt ? formatTime(squad.fetchedAt) : "not read yet"}`).join("\n")}>
                Lent hours read{" "}
                {jira.lent.some((squad) => !squad.fetchedAt)
                  ? "partly (some squads not read yet)"
                  : formatTime(jira.lent.map((squad) => squad.fetchedAt as string).sort()[0])}
              </p>
            ) : null}
          </div>
        </div>
        <p className="text-[12px] text-slate-500">
          Remaining = sprint hours − reserved activities − days off − planner estimates of stories not in Jira yet − Jira
          estimates of the open sprint (development hours for the assignee, testing hours for the QC engineer; here and on
          squads that borrow the person). A story counts from Jira once Jira has its hours, never from both. What meetings
          leave on a planning day is not free either (the board books no story work there). Managers count reserved
          activities only. It never goes below 0; anything beyond is over capacity. 🚩 = nothing left.
        </p>
        {daysPastSprintEnd > 0 ? (
          <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
            This squad&apos;s sprint ended {daysPastSprintEnd === 1 ? "yesterday" : `${daysPastSprintEnd} days ago`}. Capacity
            still shows that sprint, so days off after it are not counted yet.{" "}
            <Link href="/" className="font-medium underline underline-offset-2">
              Start New Sprint on the Dashboard
            </Link>{" "}
            to count the next one.
          </p>
        ) : null}
        {jiraError ? <p className="text-sm text-rose-700">{jiraError}</p> : null}
        {settingsError ? <p className="text-sm text-rose-700">{settingsError}</p> : null}
        {jira?.warnings.length ? <p className="text-sm text-amber-700">Not read: {jira.warnings.join(" · ")}</p> : null}
        {jira?.hours?.truncated ? (
          <p className="text-sm text-amber-700">The open sprint has more issues than one read takes; some hours are missing.</p>
        ) : null}

        {capacity ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-9" aria-label="Squad totals">
            <Tile label="People counted" value={String(capacity.totals.members)} hint="Home people with a level" />
            <Tile label="Sprint hours" value={formatHours(capacity.totals.available)} />
            <Tile label="Reserved" value={formatHours(capacity.totals.reserved)} />
            <Tile label="Days off" value={formatHours(capacity.totals.vacation)} />
            <Tile label="Planner" value={formatHours(capacity.totals.planner)} hint="Planner estimates of stories not in Jira yet" />
            <Tile label="Jira" value={formatHours(capacity.totals.jira)} />
            <Tile label="Remaining" value={formatHours(capacity.totals.remaining)} />
            <Tile
              label="Over capacity"
              value={formatHours(capacity.totals.overCapacity)}
              tone={capacity.totals.overCapacity > 0 ? "danger" : "plain"}
            />
            <Tile
              label="Flagged"
              value={String(capacity.totals.flagged)}
              tone={capacity.totals.flagged > 0 ? "danger" : "plain"}
              hint="People with no hours left"
            />
          </div>
        ) : null}
      </section>

      <section className="squad-panel p-4" aria-labelledby="capacity-people-title">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="capacity-people-title" className="text-sm font-semibold text-slate-900">
            Home people
          </h2>
          <UsageLegend />
        </div>
        {!capacity ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : capacity.rows.length === 0 ? (
          <p className="text-sm text-slate-500">No home people on this squad.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-[13px]">
              <thead className="text-[12px] text-slate-500">
                <tr>
                  <th className="px-2 py-1 font-medium">Person</th>
                  <th className="px-2 py-1 font-medium">Level</th>
                  <th className="px-2 py-1 font-medium">Track</th>
                  <th className="px-2 py-1 text-right font-medium">Days off</th>
                  <th className="px-2 py-1 text-right font-medium">Reserved</th>
                  <th className="px-2 py-1 text-right font-medium">Days off h</th>
                  <th className="px-2 py-1 text-right font-medium" title="Planner estimates of stories Jira does not count yet">
                    Planner
                  </th>
                  <th className="px-2 py-1 text-right font-medium">Jira here</th>
                  <th className="px-2 py-1 text-right font-medium">Lent</th>
                  <th className="px-2 py-1 text-right font-medium">Remaining</th>
                  <th className="px-2 py-1 text-right font-medium">Over capacity</th>
                  <th className="px-2 py-1 font-medium">
                    <span className="sr-only">Days off</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {capacity.rows.map((row) => {
                  const flagged = Boolean(row.capacity?.flagged);
                  const lentTotal = row.lent.reduce((sum, item) => sum + item.hours, 0);
                  const person = peopleBody?.people.find((item) => item.accountId === row.accountId && !item.borrowed);
                  const laterDaysOff = person
                    ? daysOffAfterSprint(sprint, person.vacations, (day) => isVacationWorkingDay(config, day))
                    : [];
                  return (
                    <Fragment key={row.accountId}>
                      <tr
                        className={`border-t border-slate-100 align-middle ${flagged ? "bg-rose-50" : ""}`}
                        aria-label={flagged ? `${row.name}: no hours left` : undefined}
                      >
                        <td className="px-2 py-1.5">
                          <div className="flex min-w-[180px] flex-col gap-1">
                            <span className="flex items-center gap-1.5 font-medium text-slate-900">
                              {flagged ? <span title="No hours left">🚩</span> : null}
                              <PersonTitleTag title={row.title} />
                              <span className="truncate">{row.name}</span>
                            </span>
                            <UsageBar row={row} />
                          </div>
                        </td>
                        <td className="px-2 py-1.5">
                          {row.level ? (
                            CAPACITY_LEVEL_LABELS[row.level]
                          ) : (
                            <span
                              className="rounded bg-amber-100 px-1.5 py-px text-[11px] font-medium text-amber-800"
                              title="Not counted until a level is set in Access Control"
                            >
                              Needs a level
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-1.5">{row.track ? ACTIVITY_TRACK_LABELS[row.track] : "Other"}</td>
                        <td className="px-2 py-1.5 text-right">
                          {row.vacationDays}
                          {laterDaysOff.length > 0 ? (
                            <span
                              className="block whitespace-nowrap text-[11px] text-slate-500"
                              title={`Not counted in this sprint:\n${laterDaysOff.map((day) => formatDay(day)).join("\n")}`}
                            >
                              +{laterDaysOff.length} after this sprint
                            </span>
                          ) : null}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          {row.capacity ? (
                            <BreakdownToggle
                              open={openReservedId === row.accountId}
                              hours={row.capacity.reserved}
                              onClick={() => setOpenReservedId((open) => (open === row.accountId ? null : row.accountId))}
                            />
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-right">{row.capacity ? formatHours(row.capacity.vacation) : "—"}</td>
                        <td
                          className="px-2 py-1.5 text-right"
                          title={
                            row.jiraIgnored
                              ? "Managers count reserved activities only"
                              : row.plannerStories.map((story) => `${story.storyName}: ${formatHours(story.hours)}`).join("\n") || undefined
                          }
                        >
                          {row.jiraIgnored ? <span className="text-slate-400">Not counted</span> : formatHours(row.plannerHere)}
                        </td>
                        <td className="px-2 py-1.5 text-right" title={row.jiraIgnored ? "Managers count reserved activities only" : undefined}>
                          {row.jiraIgnored ? <span className="text-slate-400">Not counted</span> : formatHours(row.jiraHere)}
                        </td>
                        <td
                          className="px-2 py-1.5 text-right"
                          title={row.lent.map((item) => `${item.squadName}: ${formatHours(item.hours)}`).join("\n") || undefined}
                        >
                          {lentTotal > 0 ? formatHours(lentTotal) : "—"}
                        </td>
                        <td className={`px-2 py-1.5 text-right font-semibold ${flagged ? "text-rose-700" : "text-emerald-700"}`}>
                          {row.capacity ? formatHours(row.capacity.remaining) : "—"}
                        </td>
                        <td className={`px-2 py-1.5 text-right ${row.capacity?.overCapacity ? "font-semibold text-rose-700" : ""}`}>
                          {row.capacity ? formatHours(row.capacity.overCapacity) : "—"}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <button
                            type="button"
                            className="btn-secondary px-2 py-1 text-[12px]"
                            aria-label={`Days off for ${row.name}`}
                            disabled={!person}
                            onClick={() => setVacationAccountId(row.accountId)}
                          >
                            Days off
                          </button>
                        </td>
                      </tr>
                      {openReservedId === row.accountId ? (
                        <tr className="bg-slate-50">
                          <td />
                          <td className="px-2 pb-2 pt-1" colSpan={11}>
                            <CapacityBreakdown row={row} />
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {capacity && capacity.totals.needsLevel > 0 ? (
          <p className="mt-2 text-[12px] text-amber-700">
            {capacity.totals.needsLevel} {capacity.totals.needsLevel === 1 ? "person needs" : "people need"} a level in
            Access Control before they are counted.
          </p>
        ) : null}
        {jira?.hours && jira.hours.unassignedHours > 0 ? (
          <p className="mt-1 text-[12px] text-slate-500">
            {formatHours(jira.hours.unassignedHours)} in the open sprint have nobody to count them for (no assignee, or no QC engineer for testing hours).
          </p>
        ) : null}
      </section>

      {capacity && oneToOneActivityNames.length > 0 ? (
        <OneToOneDaysPanel
          rows={capacity.rows}
          sprint={sprint}
          activityNames={oneToOneActivityNames}
          canEdit={canEditOneToOneDays}
          squadId={activeSquadId}
        />
      ) : capacity ? (
        <p className="px-1 text-[12px] text-slate-500">
          <strong className="font-semibold text-slate-700">1-1 days:</strong> no reserved activity is set to &quot;Each
          person&apos;s 1-1 day&quot; yet, so each 1-1 follows its own When. To give everyone their own day, a super admin
          sets the 1-1 activities to &quot;Each person&apos;s 1-1 day&quot; in{" "}
          <Link href="/squad?tab=sprint" className="font-medium text-blue-800 hover:underline">
            Sprint settings → Reserved activities
          </Link>
          ; the EM then picks each person&apos;s day here.
        </p>
      ) : null}

      {capacity && capacity.borrowed.length > 0 ? (
        <section className="squad-panel p-4" aria-labelledby="capacity-borrowed-title">
          <h2 id="capacity-borrowed-title" className="text-sm font-semibold text-slate-900">
            Borrowed from other squads
          </h2>
          <p className="mb-2 text-[12px] text-slate-500">
            Their reserved hours and days off count on their home squad; their Jira hours here show there as lent.
          </p>
          <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {capacity.borrowed.map((row) => (
              <li key={row.accountId} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-1.5 text-[13px]">
                <span>
                  <span className="font-medium text-slate-900">{row.name}</span>
                  <span className="text-slate-500"> · {row.homeSquadName}</span>
                </span>
                <span className="text-slate-700">
                  {formatHours(row.jiraHere)} in Jira here
                  {row.plannerHere > 0 ? ` · ${formatHours(row.plannerHere)} in the planner` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {vacationPerson ? (
        <PersonVacationDialog
          name={vacationPerson.name}
          accountId={vacationPerson.accountId}
          vacations={vacationPerson.vacations}
          canEdit={canEditVacationFor(vacationPerson)}
          config={config}
          squadHeaders={squadHeaders}
          onClose={() => setVacationAccountId(null)}
          onSaved={() => {
            if (activeSquadId) void refreshSquadPeople(activeSquadId, true);
          }}
        />
      ) : null}
    </main>
  );
}
