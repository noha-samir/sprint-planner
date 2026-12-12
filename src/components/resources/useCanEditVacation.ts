"use client";

import { useSession } from "next-auth/react";
import { sessionCapabilities } from "@/lib/access/control";
import { canEditPersonVacation } from "@/lib/planner/vacationAccess";
import { usePlannerStore } from "@/store/usePlannerStore";

/**
 * Whether the signed-in user may edit a home person's days off on the open squad.
 * @returns A checker that takes the roster person.
 */
export const useCanEditVacation = () => {
  const { data: session } = useSession();
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const caps = sessionCapabilities(session, activeSquadId);
  const role = session?.user?.role;
  const myAccountId = session?.user?.jiraAccountId?.trim() ?? "";

  return (person: { accountId: string; borrowed: boolean; headerOnly?: boolean } | undefined): boolean => {
    if (!person || person.borrowed || person.headerOnly || !person.accountId) return false;
    return canEditPersonVacation(
      {
        role: role ?? "",
        globalAdmin: Boolean(caps?.canManageUsers),
        squadRole: role === "em" || role === "editor" || role === "reviewer" ? role : null,
        canWrite: Boolean(caps?.canWrite),
        accountId: myAccountId || null,
      },
      person.accountId,
    );
  };
};
