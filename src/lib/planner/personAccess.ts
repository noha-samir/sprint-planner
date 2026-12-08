import type { PersonTitle } from "@/lib/access/personTitle";

export type AccessUserPlacement = {
  role: string;
  squadId: string | null;
  title?: PersonTitle | null;
};

export type SquadAccessPlacement = {
  onSquadAccess: boolean;
  accessSquadName: string | null;
  accessTitle: PersonTitle | null;
};

/**
 * Whether this Jira account belongs on the open squad's Access list.
 * A super admin and a membership on this squad stay with the squad. Any other squad is their home.
 * @param squadId - Squad that is open.
 * @param users - Access users linked to this Jira account by email.
 * @param extraSquadIds - Extra squad memberships for those emails.
 * @param squadNames - Display names for squad ids.
 */
export const placementForAccess = (
  squadId: string,
  users: AccessUserPlacement[],
  extraSquadIds: string[],
  squadNames: ReadonlyMap<string, string>,
): SquadAccessPlacement => {
  const onSquad =
    users.some((user) => user.role === "super_admin" || user.squadId === squadId) ||
    extraSquadIds.includes(squadId);
  const homeUser =
    users.find((user) => user.role === "super_admin" || user.squadId === squadId) ??
    users.find((user) => user.squadId && user.squadId !== squadId) ??
    users[0] ??
    null;
  const accessTitle = homeUser?.title ?? null;
  if (onSquad) {
    return { onSquadAccess: true, accessSquadName: null, accessTitle };
  }
  const otherId =
    users.find((user) => user.squadId && user.squadId !== squadId)?.squadId ??
    extraSquadIds.find((id) => id !== squadId) ??
    null;
  return {
    onSquadAccess: false,
    accessSquadName: otherId ? (squadNames.get(otherId) ?? null) : null,
    accessTitle,
  };
};
