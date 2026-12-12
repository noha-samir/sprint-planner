"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  getSquadPeople,
  getSquadPeopleServer,
  refreshSquadPeople,
  subscribeSquadPeople,
  type SquadPeopleBody,
} from "@/lib/planner/squadPeopleClient";
import { usePlannerStore } from "@/store/usePlannerStore";

/**
 * People loaded for the open squad. Starts the first load when the squad is not cached yet.
 * @returns The roster for the open squad, or null while it loads.
 */
export const useSquadPeople = (): SquadPeopleBody | null => {
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const snapshot = useSyncExternalStore(subscribeSquadPeople, getSquadPeople, getSquadPeopleServer);

  useEffect(() => {
    if (activeSquadId) void refreshSquadPeople(activeSquadId);
  }, [activeSquadId]);

  return activeSquadId && snapshot.squadId === activeSquadId ? snapshot.body : null;
};
