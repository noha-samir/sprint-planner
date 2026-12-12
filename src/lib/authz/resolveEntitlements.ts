import { readAccessRegistry, resolveUserAccount, type UserAccount } from "@/lib/access/registry";
import { sanitizeSquadKey } from "./permissions";
import type { ResolvedEntitlements, SquadEntitlement, SquadMembershipRole } from "./types";

const toMembershipRole = (role: string): SquadMembershipRole =>
  role === "em" ? "em" : role === "editor" ? "editor" : "reviewer";

function accountToMembership(account: UserAccount): SquadEntitlement[] {
  if (account.role === "super_admin") return [];
  if (!account.squadId) return [];
  return [{ squadId: account.squadId, role: toMembershipRole(account.role) }];
}

/**
 * Squad memberships for a user, from the access registry (Access Control).
 * A super admin is a global admin; anyone else gets their home squad plus every
 * squad they are listed on, limited to squads that still exist.
 *
 * @param email - User email (normalized internally)
 * @returns globalAdmin flag + squad memberships for session building
 */
export async function resolveEntitlements(email: string): Promise<ResolvedEntitlements> {
  const normalized = email.trim().toLowerCase();
  const account = await resolveUserAccount(normalized);
  if (!account || account.plannerAccess === false) {
    return { globalAdmin: false, memberships: [] };
  }
  const registry = await readAccessRegistry();

  if (account.role === "super_admin") {
    const memberships: SquadEntitlement[] = registry.squads
      .filter((s) => !s.hidden)
      .map((s) => ({ squadId: s.id, name: s.name, role: "em" as const }));
    return { globalAdmin: true, memberships };
  }

  const known = new Set(
    registry.squads.map((s) => sanitizeSquadKey(s.id)).filter((id): id is string => id != null),
  );
  const memberships: SquadEntitlement[] = [];
  const add = (squadId: string | null, role: SquadMembershipRole) => {
    const id = sanitizeSquadKey(squadId);
    if (!id || !known.has(id) || memberships.some((m) => m.squadId === id)) return;
    memberships.push({ squadId: id, role });
  };
  for (const m of accountToMembership(account)) add(m.squadId, m.role);
  for (const row of registry.squadAccounts) {
    if (row.email !== normalized) continue;
    add(row.squadId, toMembershipRole(row.role));
  }
  return { globalAdmin: false, memberships };
}
