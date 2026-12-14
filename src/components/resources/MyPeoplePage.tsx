"use client";

/** My People tab: the open squad's people grouped by title. */
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { useSession } from "next-auth/react";
import { PersonTitleTag } from "@/components/common/PersonTitleTag";
import { sessionCapabilities } from "@/lib/access/control";
import { PERSON_TITLES, personTitlePhaseClass, type PersonTitle } from "@/lib/access/personTitle";
import { BorrowPersonModal } from "@/components/resources/BorrowPersonModal";
import { PersonVacationDialog } from "@/components/resources/PersonVacationDialog";
import { ResourceInsightModal } from "@/components/resources/ResourceInsightModal";
import { useCanEditVacation } from "@/components/resources/useCanEditVacation";
import { useSquadPeople } from "@/components/resources/useSquadPeople";
import { expandDateRange, summarizeVacationRanges } from "@/lib/planner/personCapacity";
import { personCapacitySummary, TITLE_BY_RESOURCE_TYPE } from "@/lib/planner/personCard";
import {
  refreshSquadPeople,
  refreshSquadPeopleDuplicates,
  setSquadPeopleDuplicates,
  type SquadPeopleBody,
  type SquadPersonRecord,
} from "@/lib/planner/squadPeopleClient";
import { getSprintWorkingDayCountInWindow, totalWorkingHoursForSprint } from "@/lib/scheduler/calendar";
import {
  capacityDayBreakdownCopy,
  DEFAULT_DEV_HOURS_PER_DAY,
  sprintCapacityBreakdown,
} from "@/lib/scheduler/capacityBreakdown";
import { useSharedSprintSettings } from "@/lib/planner/sharedSprintSettingsClient";
import type { Resource } from "@/lib/scheduler/types";
import { usePlannerStore } from "@/store/usePlannerStore";

type SectionKey = PersonTitle | "untitled";

const TEAM_SECTIONS: Array<{ title: PersonTitle; phaseClass: string }> = [
  { title: "Backend", phaseClass: "phase-be" },
  { title: "Frontend", phaseClass: "phase-fe" },
  { title: "Mobile", phaseClass: "phase-mo" },
  { title: "Quality Control", phaseClass: "phase-qc" },
];

const byName = (a: SquadPersonRecord, b: SquadPersonRecord) => a.name.localeCompare(b.name);

const titleRank = (title: PersonTitle | null | undefined): number => {
  if (!title) return PERSON_TITLES.length;
  const index = PERSON_TITLES.indexOf(title);
  return index < 0 ? PERSON_TITLES.length : index;
};

const byTitleThenName = (a: SquadPersonRecord, b: SquadPersonRecord) => {
  const byTitle = titleRank(a.accessTitle) - titleRank(b.accessTitle);
  if (byTitle !== 0) return byTitle;
  return byName(a, b);
};

type BorrowedSquadGroup = {
  squadKey: string;
  squadLabel: string;
  people: SquadPersonRecord[];
};

const groupBorrowedBySquadAndTitle = (borrowed: SquadPersonRecord[]): BorrowedSquadGroup[] => {
  const bySquad = new Map<string, SquadPersonRecord[]>();
  for (const person of borrowed) {
    const squadKey =
      !person.homeSquadId || person.homeSquadName === "No home" ? "__no_home__" : person.homeSquadId;
    const list = bySquad.get(squadKey) ?? [];
    list.push(person);
    bySquad.set(squadKey, list);
  }
  const groups: BorrowedSquadGroup[] = [...bySquad.entries()].map(([squadKey, people]) => {
    const sample = people[0];
    const squadLabel =
      squadKey === "__no_home__"
        ? "No home"
        : sample?.homeSquadName?.trim() || sample?.homeSquadId || squadKey;
    return {
      squadKey,
      squadLabel,
      people: [...people].sort(byTitleThenName),
    };
  });
  groups.sort((a, b) => {
    if (a.squadKey === "__no_home__") return 1;
    if (b.squadKey === "__no_home__") return -1;
    return a.squadLabel.localeCompare(b.squadLabel);
  });
  return groups;
};

function RemovedTag({ person }: { person: SquadPersonRecord }) {
  if (!person.removed) return null;
  return (
    <span className="tag shrink-0 bg-rose-100 text-[10px] font-semibold text-rose-800" title="Removed from Access">
      Removed
    </span>
  );
}

/**
 * My People: fixed title sections for the open squad, then people borrowed from other squads.
 * Titles and squads are managed in Access Control.
 */
export function MyPeoplePage() {
  const { data: session } = useSession();
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const boardSquadId = usePlannerStore((state) => state.boardSquadId);
  const resources = usePlannerStore((state) => state.resources);
  const config = usePlannerStore((state) => state.config);
  const sprintUtilization = usePlannerStore((state) => state.sprintUtilization);
  const addMappedResource = usePlannerStore((state) => state.addMappedResource);
  const applyPeopleSchedule = usePlannerStore((state) => state.applyPeopleSchedule);
  const caps = sessionCapabilities(session, activeSquadId);
  const isSuperAdmin = Boolean(caps?.canManageUsers);
  const canBorrow = Boolean(caps?.canManageSprintLifecycle);
  const canEditVacationFor = useCanEditVacation();
  const peopleBody = useSquadPeople();
  const roster = useMemo(() => peopleBody?.people ?? [], [peopleBody]);
  const duplicates = peopleBody?.duplicates ?? [];

  const [insightAccountId, setInsightAccountId] = useState<string | null>(null);
  const [vacationAccountId, setVacationAccountId] = useState<string | null>(null);
  const [borrowOpen, setBorrowOpen] = useState(false);
  const [calcInfoOpen, setCalcInfoOpen] = useState(false);
  const [banner, setBanner] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const [seenSquadId, setSeenSquadId] = useState(activeSquadId);
  if (seenSquadId !== activeSquadId) {
    setSeenSquadId(activeSquadId);
    setVacationAccountId(null);
    setBorrowOpen(false);
  }

  const squadHeaders = useMemo((): Record<string, string> => (activeSquadId ? { "x-squad-id": activeSquadId } : {}), [activeSquadId]);
  const boardReady = !activeSquadId || boardSquadId === activeSquadId;
  const sprintWorkingDays = getSprintWorkingDayCountInWindow(config);
  const totalWorkingHours = totalWorkingHoursForSprint(config);
  const devHoursPerDay = useSharedSprintSettings().settings?.devHoursPerDay ?? DEFAULT_DEV_HOURS_PER_DAY;
  const capacityBreakdown = sprintCapacityBreakdown(config, sprintWorkingDays, totalWorkingHours, devHoursPerDay);

  const resourceByName = useMemo(
    () => new Map<string, Resource>((boardReady ? resources : []).map((row) => [row.name.trim().toLowerCase(), row])),
    [boardReady, resources],
  );
  const resourceByAccount = useMemo(
    () =>
      new Map<string, Resource>(
        (boardReady ? resources : [])
          .filter((row) => row.jiraAccountId?.trim())
          .map((row) => [row.jiraAccountId!.trim(), row]),
      ),
    [boardReady, resources],
  );
  const resourceForPerson = useCallback(
    (person: SquadPersonRecord) =>
      (person.accountId ? resourceByAccount.get(person.accountId) : undefined) ??
      resourceByName.get(person.name.trim().toLowerCase()),
    [resourceByAccount, resourceByName],
  );

  useEffect(() => {
    if (!peopleBody) return;
    const personOffDays: Record<string, string[]> = {};
    const personLentHours: Record<string, number> = {};
    const borrowedPeople: string[] = [];
    for (const person of peopleBody.people) {
      if (person.headerOnly) continue;
      if (person.borrowed) {
        borrowedPeople.push(person.name);
        continue;
      }
      personOffDays[person.name] = person.vacations.flatMap((row) => expandDateRange(row.startDate, row.endDate));
      personLentHours[person.name] = person.lentHours;
    }
    applyPeopleSchedule({ personOffDays, personLentHours, borrowedPeople });
  }, [peopleBody, applyPeopleSchedule]);

  useEffect(() => {
    if (!activeSquadId || !isSuperAdmin) return;
    void refreshSquadPeopleDuplicates(activeSquadId);
  }, [activeSquadId, isSuperAdmin]);

  useEffect(() => {
    const reload = () => {
      if (activeSquadId) void refreshSquadPeople(activeSquadId, true);
    };
    window.addEventListener("access-registry-updated", reload);
    window.addEventListener("people-roster-refresh", reload);
    return () => {
      window.removeEventListener("access-registry-updated", reload);
      window.removeEventListener("people-roster-refresh", reload);
    };
  }, [activeSquadId]);

  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), 10_000);
    return () => clearTimeout(timer);
  }, [banner]);

  const sections = useMemo(() => {
    const home = new Map<SectionKey, SquadPersonRecord[]>();
    const borrowed: SquadPersonRecord[] = [];
    for (const person of roster) {
      if (person.borrowed) {
        borrowed.push(person);
        continue;
      }
      const resource = resourceForPerson(person);
      const key: SectionKey = person.headerOnly
        ? "Senior Engineering Manager"
        : person.accessTitle ?? (resource ? TITLE_BY_RESOURCE_TYPE[resource.type] : undefined) ?? "untitled";
      const list = home.get(key) ?? [];
      list.push(person);
      home.set(key, list);
    }
    for (const list of home.values()) list.sort(byName);
    return { home, borrowedGroups: groupBorrowedBySquadAndTitle(borrowed) };
  }, [roster, resourceForPerson]);

  const borrowedCount = useMemo(
    () => sections.borrowedGroups.reduce((sum, group) => sum + group.people.length, 0),
    [sections.borrowedGroups],
  );

  const onSquadCount = roster.filter((person) => !person.borrowed && !person.headerOnly && !person.removed).length;

  const daysOffButton = (person: SquadPersonRecord) => {
    const dayCount = summarizeVacationRanges(config, person.vacations).workingDayKeys.length;
    const canEdit = canEditVacationFor(person);
    const hint =
      dayCount === 0
        ? canEdit
          ? `Add days off for ${person.name}`
          : `${person.name} has no days off`
        : `${canEdit ? "Edit" : "View"} ${dayCount} working ${dayCount === 1 ? "day" : "days"} off for ${person.name}`;
    return (
      <button
        type="button"
        className={`people-days-off${dayCount > 0 ? " people-days-off-set" : ""}`}
        aria-label={hint}
        title={hint}
        onClick={(event) => {
          event.stopPropagation();
          setVacationAccountId(person.accountId);
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <rect x="2" y="3" width="12" height="11" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M2 6.5h12M5 2v2.5M11 2v2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        <span>{dayCount === 0 ? "Days off" : dayCount === 1 ? "1 day" : `${dayCount} days`}</span>
      </button>
    );
  };

  const insightProps = (person: SquadPersonRecord) => ({
    role: "button" as const,
    tabIndex: 0,
    title: resourceForPerson(person)
      ? "Click to view assigned tasks"
      : "Click to view this person",
    onClick: () => setInsightAccountId(person.accountId),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      setInsightAccountId(person.accountId);
    },
  });

  const renderHeaderCard = (person: SquadPersonRecord, emphasized: boolean, allowDaysOff: boolean) => (
    <div
      key={person.accountId}
      className={emphasized ? "people-role-card people-role-card-em" : "people-role-card people-role-header"}
      {...insightProps(person)}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <PersonTitleTag title={person.accessTitle} />
        <span className={`min-w-0 flex-1 truncate ${emphasized ? "text-[15px] font-bold" : "text-[13px] font-semibold"}`} title={person.name}>
          {person.name}
        </span>
        <RemovedTag person={person} />
        {allowDaysOff && !person.headerOnly ? daysOffButton(person) : null}
      </div>
    </div>
  );

  const renderTeamCard = (person: SquadPersonRecord, phaseClass: string) => {
    const resource = resourceForPerson(person);
    const sprintUtil = resource
      ? sprintUtilization.perMember.find((entry) => entry.name === resource.name && entry.type === resource.type)
      : undefined;
    const originUtil = resource
      ? sprintUtilization.perMemberByOrigin.find((entry) => entry.name === resource.name && entry.type === resource.type)
      : undefined;
    const takenHours = sprintUtil?.takenHours ?? 0;
    const newSprintTaken = originUtil?.newSprintTakenHours ?? 0;
    const carryOverTaken = originUtil?.carryOverTakenHours ?? 0;
    const { homeCapacity, loadHours, hoursLeft, overloadHours, utilizationPct } = personCapacitySummary({
      config,
      vacations: person.vacations,
      lentHours: person.lentHours,
      takenHours,
      devHoursPerDay,
    });
    return (
      <div
        key={person.accountId}
        className={`flex w-72 max-w-full shrink-0 flex-col rounded-xl border p-1.5 cursor-pointer ${phaseClass}`}
        {...insightProps(person)}
      >
        <div className="flex min-w-0 items-center gap-1">
          <div className="field-input flex min-w-0 flex-1 items-center gap-2 bg-white/80 px-1.5 py-1 text-[12px] font-semibold text-slate-900" title={person.name}>
            <PersonTitleTag
              title={person.accessTitle ?? (resource ? TITLE_BY_RESOURCE_TYPE[resource.type] : null)}
            />
            <span className="min-w-0 flex-1 truncate">{person.name}</span>
            <RemovedTag person={person} />
          </div>
          {daysOffButton(person)}
        </div>
        <div className="mt-1 space-y-1 rounded-lg border border-white/40 bg-white/50 p-1.5">
          <div className="grid min-w-0 grid-cols-3 gap-1 text-[9px]">
            <div className="rounded-md border border-white/50 bg-white/70 px-1.5 py-1">
              <div className="font-semibold text-slate-700">Carried / New / Left</div>
              <div className="font-bold tabular-nums text-slate-900">
                {`${Math.round(carryOverTaken)} / ${Math.round(newSprintTaken)} / ${Math.round(hoursLeft)}`}
              </div>
              <div className="mt-0.5 text-[8px] leading-tight text-slate-600">{`Lent ${Math.round(person.lentHours)}h`}</div>
            </div>
            <div className="rounded-md border border-white/50 bg-white/70 px-1.5 py-1">
              <div className="font-semibold text-slate-700">Util %</div>
              <div className="font-bold tabular-nums text-slate-900">{utilizationPct}%</div>
            </div>
            <div className="rounded-md border border-white/50 bg-white/70 px-1.5 py-1">
              <div className="font-semibold text-slate-700">Total</div>
              <div className="font-bold tabular-nums text-slate-900">{Math.round(totalWorkingHours)}h</div>
              <button
                type="button"
                className="mt-0.5 block w-full text-center text-[8px] font-semibold text-blue-800 underline"
                onClick={(event) => {
                  event.stopPropagation();
                  setCalcInfoOpen(true);
                }}
              >
                How?
              </button>
            </div>
          </div>
          {loadHours > homeCapacity ? (
            <div className="flex justify-end">
              <span className="tag bg-yellow-100 text-[9px] text-yellow-700">Overload +{Math.round(overloadHours)}h</span>
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  const leadPanel = (title: PersonTitle, phaseClass: string, render: (person: SquadPersonRecord) => ReactNode) => {
    const rows = sections.home.get(title) ?? [];
    return (
      <section id={`my-people-${title}`} className={`people-lead-panel ${phaseClass}`}>
        <h3 className="text-sm font-semibold">
          {title}
          <span className="ml-2 font-normal">{rows.length}</span>
        </h3>
        {rows.length === 0 ? (
          <p className="mt-1 text-sm font-normal opacity-70">None</p>
        ) : (
          <div className="mt-2 flex flex-wrap gap-2">{rows.map(render)}</div>
        )}
      </section>
    );
  };

  const teamPanel = (title: string, phaseClass: string, rows: SquadPersonRecord[], render: (person: SquadPersonRecord) => ReactNode) => (
    <section key={title} id={`my-people-${title}`} className="squad-panel overflow-hidden">
      <header className={`border-b border-black/10 px-3 py-2 ${phaseClass}`}>
        <h3 className="text-sm font-semibold text-slate-900">
          {title}
          <span className="ml-2 font-normal text-slate-600">{rows.length}</span>
        </h3>
      </header>
      {rows.length === 0 ? (
        <p className="px-3 py-3 text-sm text-slate-500">None</p>
      ) : (
        <div className="flex flex-wrap gap-2 p-3">{rows.map(render)}</div>
      )}
    </section>
  );

  const openPerson = roster.find((row) => row.accountId === vacationAccountId);
  const untitled = sections.home.get("untitled") ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      {isSuperAdmin && duplicates.length > 0 ? (
        <div className="shrink-0 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">Pick a home squad before these people can be added again.</p>
          {duplicates.map((row) => (
            <label key={row.accountId} className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{row.resourceName}</span>
              <select
                className="field-input px-2 py-1 text-xs"
                defaultValue=""
                onChange={(event) => {
                  const squadId = event.target.value;
                  if (!squadId) return;
                  void (async () => {
                    const response = await fetch("/api/people", {
                      method: "PUT",
                      headers: { "Content-Type": "application/json", ...squadHeaders },
                      body: JSON.stringify({ accountId: row.accountId, squadId }),
                    });
                    const body = (await response.json().catch(() => null)) as {
                      error?: string;
                      duplicates?: SquadPeopleBody["duplicates"];
                    } | null;
                    if (!response.ok) {
                      setBanner({ text: body?.error || "Could not save the home squad.", tone: "error" });
                      return;
                    }
                    if (activeSquadId && body?.duplicates) setSquadPeopleDuplicates(activeSquadId, body.duplicates);
                    setBanner({ text: `${row.resourceName} now belongs to that squad.`, tone: "info" });
                    if (activeSquadId) void refreshSquadPeople(activeSquadId, true);
                  })();
                }}
              >
                <option value="">Choose home squad…</option>
                {row.squads.map((squad) => (
                  <option key={squad.squadId} value={squad.squadId}>
                    {squad.squadName}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ) : null}

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">
          {peopleBody ? `${onSquadCount} ${onSquadCount === 1 ? "person" : "people"} on this squad.` : "Loading people…"}
        </p>
        {canBorrow ? (
          <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setBorrowOpen(true)}>
            Borrow
          </button>
        ) : null}
      </div>

      {banner ? (
        <div
          className={
            banner.tone === "error"
              ? "flex shrink-0 items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900"
              : "flex shrink-0 items-start gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900"
          }
          role={banner.tone === "error" ? "alert" : "status"}
        >
          <p className="min-w-0 flex-1">{banner.text}</p>
          <button
            type="button"
            className="shrink-0 rounded-md px-1.5 py-0.5 text-base leading-none hover:bg-black/5"
            aria-label="Dismiss notification"
            onClick={() => setBanner(null)}
          >
            ×
          </button>
        </div>
      ) : null}

      {!peopleBody ? (
        <p className="squad-panel px-3 py-8 text-center text-sm text-slate-500">Loading people…</p>
      ) : (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto [scrollbar-width:thin]">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {leadPanel("Senior Engineering Manager", "phase-int", (person) => renderHeaderCard(person, false, false))}
            {leadPanel("Engineering Manager", "phase-int", (person) => renderHeaderCard(person, true, true))}
            {leadPanel("Product Manager", "phase-pm", (person) => renderHeaderCard(person, false, false))}
          </div>
          {TEAM_SECTIONS.map(({ title, phaseClass }) =>
            teamPanel(title, phaseClass, sections.home.get(title) ?? [], (person) => renderTeamCard(person, phaseClass)),
          )}
          {untitled.length > 0
            ? teamPanel("No title in Access", "phase-int", untitled, (person) => renderHeaderCard(person, false, false))
            : null}
          <section id="my-people-Borrowed" className="squad-panel overflow-hidden">
            <header className="border-b border-black/10 px-3 py-2 phase-int">
              <h3 className="text-sm font-semibold text-slate-900">
                Borrowed
                <span className="ml-2 font-normal text-slate-600">{borrowedCount}</span>
              </h3>
            </header>
            {borrowedCount === 0 ? (
              <p className="px-3 py-3 text-sm text-slate-500">None</p>
            ) : (
              <div className="space-y-4 p-3">
                {sections.borrowedGroups.map((group) => (
                  <div key={group.squadKey}>
                    <p className="mb-1.5 text-[11px] font-medium text-slate-500">
                      {group.squadLabel}
                      <span className="ml-1 text-slate-400">{group.people.length}</span>
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {group.people.map((person) => (
                        <div
                          key={person.accountId}
                          className={`people-role-card people-role-header people-role-borrowed ${personTitlePhaseClass(person.accessTitle)}`}
                          {...insightProps(person)}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <PersonTitleTag title={person.accessTitle} />
                            <span className="min-w-0 truncate text-[13px] font-semibold" title={person.name}>
                              {person.name}
                            </span>
                            <RemovedTag person={person} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <BorrowPersonModal
        open={borrowOpen}
        activeSquadId={activeSquadId}
        onClose={() => setBorrowOpen(false)}
        onBorrowed={(resource, homeSquadName) => {
          addMappedResource(resource);
          setBanner({ text: `Borrowed ${resource.name} from ${homeSquadName}.`, tone: "info" });
          if (activeSquadId) void refreshSquadPeople(activeSquadId, true);
        }}
      />

      {openPerson ? (
        <PersonVacationDialog
          name={openPerson.name}
          accountId={openPerson.accountId}
          vacations={openPerson.vacations}
          canEdit={canEditVacationFor(openPerson)}
          config={config}
          squadHeaders={squadHeaders}
          onClose={() => setVacationAccountId(null)}
          onSaved={() => {
            if (activeSquadId) void refreshSquadPeople(activeSquadId, true);
          }}
        />
      ) : null}

      {calcInfoOpen ? (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setCalcInfoOpen(false)}
          role="presentation"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <h3 className="text-base font-semibold text-slate-900">Capacity & utilization</h3>
            <div className="mt-2 space-y-1 text-[12px] text-slate-700">
              <p>
                Working days: <span className="font-bold">{sprintWorkingDays}</span>
              </p>
              <p>
                Total: <span className="font-bold">{Math.round(totalWorkingHours)}h</span> ({sprintWorkingDays} × {config.hoursPerDay}h/day)
              </p>
              <p>
                Dev: <span className="font-bold">{capacityBreakdown.devHours}h</span> · Preparations:{" "}
                <span className="font-bold">{capacityBreakdown.prepHours}h</span>
              </p>
              <p className="text-slate-600">{capacityDayBreakdownCopy(config.hoursPerDay, devHoursPerDay)}</p>
              <p className="text-slate-600">Taken / Rem uses dev capacity only. UAT and Production stories are excluded from Taken.</p>
            </div>
            <div className="mt-3 flex justify-end">
              <button type="button" className="btn-primary px-3 py-1.5 text-[12px]" onClick={() => setCalcInfoOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ResourceInsightModal
        accountId={insightAccountId}
        hideResourcesLink
        onClose={() => setInsightAccountId(null)}
      />
    </div>
  );
}
