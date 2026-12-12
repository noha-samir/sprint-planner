import type { SquadMembershipRole } from "@/lib/authz/types";

export type SquadMembership = { squadId: string; role: SquadMembershipRole };

export type MemberSessionScope = {
  role: SquadMembershipRole;
  squadId: string;
  allowedSquads: string[];
  squadRoles: Record<string, SquadMembershipRole>;
};

/**
 * Squads a member may sign into. Someone who is an editor somewhere and EM nowhere
 * may only open the squads where they are an editor.
 */
export const signInSquadsForMemberships = <T extends SquadMembership>(memberships: T[]): T[] => {
  const hasEm = memberships.some((m) => m.role === "em");
  const editorSquads = memberships.filter((m) => m.role === "editor");
  return !hasEm && editorSquads.length > 0 ? editorSquads : memberships;
};

/**
 * The session scope of a non-admin member: their role on the squad they opened, and that squad only.
 * A role held on another squad never carries over. Returns null when the squad is not one they may open.
 */
export const memberSessionScope = (
  memberships: SquadMembership[],
  squadId: string | null,
): MemberSessionScope | null => {
  if (!squadId) return null;
  const membership = signInSquadsForMemberships(memberships).find((m) => m.squadId === squadId);
  if (!membership) return null;
  return {
    role: membership.role,
    squadId,
    allowedSquads: [squadId],
    squadRoles: { [squadId]: membership.role },
  };
};
