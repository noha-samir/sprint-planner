"use client";

/**
 * Keeps the open squad's plan in step with its people on every page: home people's days off, hours lent to other
 * squads, who is borrowed, and each leveled person's story hours per day after reserved activities.
 */
import { useEffect, useMemo } from "react";
import { useSquadPeople } from "@/components/resources/useSquadPeople";
import { useCapacitySettingsState } from "@/lib/capacity/capacitySettingsClient";
import { capacitySprintFromConfig, storyHoursByPerson } from "@/lib/capacity/squadCapacity";
import { expandDateRange } from "@/lib/planner/personCapacity";
import type { Config } from "@/lib/scheduler/types";
import { usePlannerStore } from "@/store/usePlannerStore";

type PeoplePatch = Required<Pick<Config, "personOffDays" | "personLentHours" | "borrowedPeople" | "personStoryHours">>;

const samePatch = (config: Config, patch: PeoplePatch) =>
  JSON.stringify([config.personOffDays ?? {}, config.personLentHours ?? {}, config.borrowedPeople ?? [], config.personStoryHours ?? {}]) ===
  JSON.stringify([patch.personOffDays, patch.personLentHours, patch.borrowedPeople, patch.personStoryHours]);

/** Renders nothing; applies the people patch whenever the roster, the activities or the sprint dates change. */
export function PeopleScheduleSync() {
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const boardSquadId = usePlannerStore((state) => state.boardSquadId);
  const config = usePlannerStore((state) => state.config);
  const applyPeopleSchedule = usePlannerStore((state) => state.applyPeopleSchedule);
  const peopleBody = useSquadPeople();
  const { settings } = useCapacitySettingsState();

  const sprint = useMemo(() => capacitySprintFromConfig(config), [config]);
  const patch = useMemo((): PeoplePatch | null => {
    if (!peopleBody) return null;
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
    const personStoryHours = settings ? storyHoursByPerson(sprint, peopleBody.people, settings.reservedActivities) : {};
    return { personOffDays, personLentHours, borrowedPeople, personStoryHours };
  }, [peopleBody, settings, sprint]);

  useEffect(() => {
    if (!patch || !activeSquadId || boardSquadId !== activeSquadId) return;
    if (samePatch(config, patch)) return;
    applyPeopleSchedule(patch);
  }, [patch, activeSquadId, boardSquadId, config, applyPeopleSchedule]);

  return null;
}
