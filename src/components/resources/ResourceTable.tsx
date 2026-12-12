"use client";

import { useMemo, useState } from "react";
import { PersonVacationDialog } from "@/components/resources/PersonVacationDialog";
import { VacationCalendarModal } from "@/components/resources/VacationCalendarModal";
import { useCanEditVacation } from "@/components/resources/useCanEditVacation";
import { useSquadPeople } from "@/components/resources/useSquadPeople";
import { refreshSquadPeople } from "@/lib/planner/squadPeopleClient";
import { usePlannerStore } from "@/store/usePlannerStore";

const TEAM_BY_RESOURCE_TYPE: Record<string, string> = {
  BE: "Backend",
  FE: "Frontend",
  MO: "Mobile",
  QC: "Quality Control",
  PM: "Product Manager",
};

/**
 * Vacations tab: days off for the people whose home is the open squad.
 */
export function ResourceTable() {
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const resources = usePlannerStore((state) => state.resources);
  const config = usePlannerStore((state) => state.config);
  const canEditVacationFor = useCanEditVacation();
  const peopleBody = useSquadPeople();
  const roster = useMemo(() => peopleBody?.people ?? [], [peopleBody]);
  const [vacationAccountId, setVacationAccountId] = useState<string | null>(null);
  const [seenSquadId, setSeenSquadId] = useState(activeSquadId);
  if (seenSquadId !== activeSquadId) {
    setSeenSquadId(activeSquadId);
    setVacationAccountId(null);
  }

  const squadHeaders = useMemo((): Record<string, string> => (activeSquadId ? { "x-squad-id": activeSquadId } : {}), [activeSquadId]);

  const calendarPeople = roster.flatMap((person) => {
    if (person.borrowed || person.headerOnly || person.removed) return [];
    if (person.homeSquadId && person.homeSquadId !== activeSquadId) return [];
    const resource = resources.find((row) => row.name.trim().toLowerCase() === person.name.trim().toLowerCase());
    return [
      {
        accountId: person.accountId,
        name: person.name,
        team: person.accessTitle ?? (resource ? TEAM_BY_RESOURCE_TYPE[resource.type] ?? resource.type : "Squad"),
        vacations: person.vacations,
      },
    ];
  });
  const openPerson = roster.find((row) => row.accountId === vacationAccountId);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      <VacationCalendarModal
        embedded
        squadId={activeSquadId}
        config={config}
        people={calendarPeople}
        onOpenPerson={(accountId) => {
          if (roster.some((row) => row.accountId === accountId)) setVacationAccountId(accountId);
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
    </div>
  );
}
