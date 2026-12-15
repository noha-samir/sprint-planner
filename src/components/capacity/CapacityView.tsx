"use client";

/**
 * Capacity page: each home person's sprint hours (reserved activities, days off and Jira sub-task estimates,
 * with hours lent to other squads), what is left for story work, and a red flag when nothing is left.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import { PersonTitleTag } from "@/components/common/PersonTitleTag";
import { PersonVacationDialog } from "@/components/resources/PersonVacationDialog";
import { useCanEditVacation } from "@/components/resources/useCanEditVacation";
import { useSquadPeople } from "@/components/resources/useSquadPeople";
import { ACTIVITY_TRACK_LABELS, CAPACITY_LEVEL_LABELS } from "@/lib/capacity/activities";
import { useCapacitySettingsState } from "@/lib/capacity/capacitySettingsClient";
import {
  buildSquadCapacity,
  capacitySprintFromConfig,
  type HomeCapacityRow,
  type LentHours,
} from "@/lib/capacity/squadCapacity";
import { refreshSquadPeople } from "@/lib/planner/squadPeopleClient";
import { usePlannerStore } from "@/store/usePlannerStore";

type JiraHoursBody = {
  hours: {
    hoursByAccount: Record<string, number>;
    unassignedHours: number;
    subtaskCount: number;
    truncated: boolean;
    fetchedAt: string;
  } | null;
  lent: Array<LentHours & { fetchedAt: string | null }>;
  warnings: string[];
};

const formatHours = (hours: number) => `${Number.isInteger(hours) ? hours : hours.toFixed(1)} h`;

const formatDay = (value: string) => {
  const parsed = parseISO(value);
  return Number.isNaN(parsed.getTime()) ? value : format(parsed, "EEE d MMM");
};

const formatTime = (value: string) => {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : format(parsed, "d MMM, HH:mm");
};

const readError = async (response: Response, fallback: string) => {
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return body?.error?.trim() || fallback;
};

/** One bar: reserved, days off and Jira hours against the sprint's available hours. */
function UsageBar({ row }: { row: HomeCapacityRow }) {
  const capacity = row.capacity;
  if (!capacity || capacity.available <= 0) return null;
  const parts = [
    { key: "reserved", hours: capacity.reserved, className: "bg-slate-400", label: "Reserved" },
    { key: "vacation", hours: capacity.vacation, className: "bg-amber-400", label: "Days off" },
    { key: "jira", hours: capacity.jira, className: "bg-sky-500", label: "Jira" },
  ];
  const used = parts.reduce((sum, part) => sum + part.hours, 0);
  const scale = Math.max(capacity.available, used);
  return (
    <div
      className="flex h-2 w-full overflow-hidden rounded-full bg-emerald-100"
      role="img"
      aria-label={`Reserved ${capacity.reserved} h, days off ${capacity.vacation} h, Jira ${capacity.jira} h, left ${capacity.remaining} h of ${capacity.available} h`}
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
  );
}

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
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const config = usePlannerStore((state) => state.config);
  const peopleBody = useSquadPeople();
  const { settings: capacitySettings, error: settingsError } = useCapacitySettingsState();
  const canEditVacationFor = useCanEditVacation();
  const squadHeaders = useMemo((): Record<string, string> => (activeSquadId ? { "x-squad-id": activeSquadId } : {}), [activeSquadId]);

  const [jira, setJira] = useState<JiraHoursBody | null>(null);
  const [jiraError, setJiraError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [vacationAccountId, setVacationAccountId] = useState<string | null>(null);
  const autoReadFor = useRef<string | null>(null);

  const refreshJira = useCallback(async () => {
    if (!activeSquadId) return;
    setRefreshing(true);
    setJiraError(null);
    try {
      const response = await fetch("/api/capacity/jira-hours", { method: "POST", headers: squadHeaders });
      if (!response.ok) {
        setJiraError(await readError(response, "Could not read the open sprint from Jira."));
        return;
      }
      setJira((await response.json()) as JiraHoursBody);
    } catch {
      setJiraError("Could not read the open sprint from Jira.");
    } finally {
      setRefreshing(false);
    }
  }, [activeSquadId, squadHeaders]);

  useEffect(() => {
    if (!activeSquadId) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/capacity/jira-hours", { headers: squadHeaders, cache: "no-store" });
        if (cancelled) return;
        if (!response.ok) {
          setJiraError(await readError(response, "Could not load the Jira hours."));
          return;
        }
        const body = (await response.json()) as JiraHoursBody;
        if (cancelled) return;
        setJira(body);
        setJiraError(null);
        // First visit for this squad: read Jira once so the page is not empty.
        if (!body.hours && autoReadFor.current !== activeSquadId) {
          autoReadFor.current = activeSquadId;
          void refreshJira();
        }
      } catch {
        if (!cancelled) setJiraError("Could not load the Jira hours.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeSquadId, squadHeaders, refreshJira]);

  const sprint = useMemo(() => capacitySprintFromConfig(config), [config]);
  const capacity = useMemo(() => {
    if (!peopleBody || !capacitySettings) return null;
    return buildSquadCapacity(
      sprint,
      peopleBody.people,
      capacitySettings.reservedActivities,
      jira?.hours?.hoursByAccount ?? {},
      jira?.lent ?? [],
    );
  }, [sprint, peopleBody, capacitySettings, jira]);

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
              {sprint.planningDay ? ` · planning on ${formatDay(sprint.planningDay)}` : ""}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <button type="button" className="btn-secondary" disabled={refreshing || !activeSquadId} onClick={() => void refreshJira()}>
              {refreshing ? "Reading Jira…" : "Refresh from Jira"}
            </button>
            <p className="text-[12px] text-slate-500">
              {jira?.hours
                ? `Jira read ${formatTime(jira.hours.fetchedAt)} · ${jira.hours.subtaskCount} sub-tasks`
                : refreshing
                  ? "Reading the open sprint…"
                  : "Jira not read yet"}
            </p>
          </div>
        </div>
        <p className="text-[12px] text-slate-500">
          Remaining = sprint hours − reserved activities − days off − Jira sub-task estimates (stories and technical
          stories in the open sprint, here and on squads that borrow the person). It never goes below 0; anything beyond
          is over capacity. 🚩 = nothing left.
        </p>
        {jiraError ? <p className="text-sm text-rose-700">{jiraError}</p> : null}
        {settingsError ? <p className="text-sm text-rose-700">{settingsError}</p> : null}
        {jira?.warnings.length ? <p className="text-sm text-amber-700">Not read: {jira.warnings.join(" · ")}</p> : null}
        {jira?.hours?.truncated ? (
          <p className="text-sm text-amber-700">The open sprint has more sub-tasks than one read takes; some hours are missing.</p>
        ) : null}

        {capacity ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8" aria-label="Squad totals">
            <Tile label="People counted" value={String(capacity.totals.members)} hint="Home people with a level" />
            <Tile label="Sprint hours" value={formatHours(capacity.totals.available)} />
            <Tile label="Reserved" value={formatHours(capacity.totals.reserved)} />
            <Tile label="Days off" value={formatHours(capacity.totals.vacation)} />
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
          <p className="flex flex-wrap items-center gap-3 text-[12px] text-slate-500">
            <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded bg-slate-400" /> Reserved</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded bg-amber-400" /> Days off</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded bg-sky-500" /> Jira</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded bg-emerald-100 ring-1 ring-emerald-300" /> Left</span>
          </p>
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
                  return (
                    <tr
                      key={row.accountId}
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
                      <td className="px-2 py-1.5 text-right">{row.vacationDays}</td>
                      <td className="px-2 py-1.5 text-right">{row.capacity ? formatHours(row.capacity.reserved) : "—"}</td>
                      <td className="px-2 py-1.5 text-right">{row.capacity ? formatHours(row.capacity.vacation) : "—"}</td>
                      <td className="px-2 py-1.5 text-right">{formatHours(row.jiraHere)}</td>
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
            {formatHours(jira.hours.unassignedHours)} of open-sprint sub-tasks have no assignee and are not counted.
          </p>
        ) : null}
      </section>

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
                <span className="text-slate-700">{formatHours(row.jiraHere)} in Jira here</span>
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
