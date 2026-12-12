import { sanitizeSquadKey } from "@/lib/authz/permissions";
import type { AccessRegistry, Squad, UserAccount } from "./registry";

/** Users section filter that lists only super admins. */
export const SUPER_ADMIN_USER_FILTER = "super_admins";

/** Users section filter that lists only soft-deleted people. */
export const REMOVED_USER_FILTER = "removed";

export type UserSquadFilter =
  | "all"
  | typeof SUPER_ADMIN_USER_FILTER
  | typeof REMOVED_USER_FILTER
  | (string & {});

export const isUnrestrictedUserManagement = (access: {
  globalAdmin?: boolean;
  role?: string;
}): boolean => Boolean(access.globalAdmin) || access.role === "super_admin";

/**
 * Squad ids a viewer may see on User Management.
 * Super admin: null (all squads). Others: allowed / primary squads only.
 */
export const allowedSquadIdsForUserManagement = (access: {
  globalAdmin?: boolean;
  role?: string;
  squadId?: string | null;
  allowedSquads?: string[];
}): string[] | null => {
  if (isUnrestrictedUserManagement(access)) {
    return null;
  }
  const ids = new Set<string>();
  for (const raw of access.allowedSquads ?? []) {
    const id = sanitizeSquadKey(raw);
    if (id) ids.add(id);
  }
  const primary = sanitizeSquadKey(access.squadId ?? null);
  if (primary) ids.add(primary);
  return [...ids];
};

type UserHomeFields = Pick<UserAccount, "email" | "squadId" | "deletedAt"> & {
  role?: UserAccount["role"];
  /** PersonHome squad when known; preferred over User.squadId for placement. */
  homeSquadId?: string | null;
  savedEmail?: string | null;
  removed?: boolean;
};

export type SquadLeadRegistry = Pick<AccessRegistry, "squadAccounts" | "squads">;

/** Home / sit squad used for Access squad lists (PersonHome wins when present). */
export const accessHomeSquadId = (user: Pick<UserHomeFields, "squadId" | "homeSquadId">): string | null => {
  if (user.homeSquadId !== undefined) return user.homeSquadId;
  return user.squadId ?? null;
};

/**
 * Whether this email is the EM or a PM on the given squad.
 */
export const emailIsSquadLead = (
  email: string,
  squadId: string,
  squads: Array<Pick<Squad, "id" | "emEmail" | "pmEmails">>,
): boolean => {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  const squad = squads.find((row) => row.id === squadId);
  if (!squad) return false;
  if (squad.emEmail.trim().toLowerCase() === normalized) return true;
  return (squad.pmEmails ?? []).some((pm) => pm.trim().toLowerCase() === normalized);
};

/**
 * Map email → squad ids where that email is EM or PM.
 */
export const squadLeadSquadIdsByEmail = (
  squads: Array<Pick<Squad, "id" | "emEmail" | "pmEmails">>,
): Map<string, string[]> => {
  const map = new Map<string, string[]>();
  for (const squad of squads) {
    const leads = [
      squad.emEmail.trim().toLowerCase(),
      ...(squad.pmEmails ?? []).map((pm) => pm.trim().toLowerCase()),
    ].filter(Boolean);
    for (const email of leads) {
      const list = map.get(email) ?? [];
      if (!list.includes(squad.id)) list.push(squad.id);
      map.set(email, list);
    }
  }
  return map;
};

export const emailsOnSquad = (
  registry: Pick<AccessRegistry, "users" | "squadAccounts" | "squads"> & {
    users: Array<UserAccount & { homeSquadId?: string | null }>;
  },
  squadId: string,
): Set<string> => {
  const emails = new Set<string>();
  const removedEmails = new Set(
    registry.users
      .filter((user) => Boolean(user.deletedAt))
      .map((user) => user.email.trim().toLowerCase()),
  );
  for (const user of registry.users) {
    if (user.deletedAt) continue;
    if (accessHomeSquadId(user) === squadId) {
      emails.add(user.email.trim().toLowerCase());
    }
  }
  for (const row of registry.squadAccounts) {
    const email = row.email.trim().toLowerCase();
    if (row.squadId === squadId && !removedEmails.has(email)) {
      emails.add(email);
    }
  }
  const squad = registry.squads.find((row) => row.id === squadId);
  if (squad) {
    const em = squad.emEmail.trim().toLowerCase();
    if (em && !removedEmails.has(em)) emails.add(em);
    for (const pm of squad.pmEmails ?? []) {
      const email = pm.trim().toLowerCase();
      if (email && !removedEmails.has(email)) emails.add(email);
    }
  }
  return emails;
};

/**
 * Whether a user row belongs to the selected users filter.
 * Super admins match All squads, Super admins, and their home squad.
 * Soft-deleted people match only the Removed filter.
 * Unsaved empty emails stay visible so a new row is not hidden by a squad filter.
 * Squad membership prefers homeSquadId (PersonHome) over User.squadId, and includes Squad.emEmail / pmEmails.
 */
export const userMatchesSquadFilter = (
  user: UserHomeFields,
  squadFilter: UserSquadFilter,
  registry: SquadLeadRegistry,
): boolean => {
  const removed = Boolean(user.deletedAt) || user.removed === true;
  if (squadFilter === REMOVED_USER_FILTER) {
    return removed;
  }
  if (removed) {
    return false;
  }
  if (squadFilter === SUPER_ADMIN_USER_FILTER) {
    return user.role === "super_admin";
  }
  if (squadFilter === "all") {
    return true;
  }
  if (!user.email.trim() && !user.savedEmail) {
    return true;
  }
  if (accessHomeSquadId(user) === squadFilter) {
    return true;
  }
  const email = user.email.trim().toLowerCase() || user.savedEmail?.trim().toLowerCase() || "";
  if (!email) {
    return true;
  }
  if (emailIsSquadLead(email, squadFilter, registry.squads)) {
    return true;
  }
  if (user.role === "super_admin") {
    return false;
  }
  return registry.squadAccounts.some(
    (row) => row.squadId === squadFilter && row.email.trim().toLowerCase() === email,
  );
};

/**
 * Strip squads / users the viewer is not entitled to see.
 */
export const scopeAccessRegistry = (
  registry: AccessRegistry,
  allowedSquadIds: string[] | null,
): AccessRegistry => {
  if (allowedSquadIds == null) {
    return registry;
  }
  const allowed = new Set(allowedSquadIds);
  const emails = new Set<string>();
  for (const squadId of allowed) {
    for (const email of emailsOnSquad(registry, squadId)) {
      emails.add(email);
    }
  }
  // Soft-deleted people stay visible under Removed even though they leave active squad membership.
  for (const user of registry.users) {
    if (!user.deletedAt || user.role === "super_admin") continue;
    const email = user.email.trim().toLowerCase();
    const homeId = accessHomeSquadId(user);
    if (homeId && allowed.has(homeId)) {
      emails.add(email);
      continue;
    }
    if (
      registry.squadAccounts.some(
        (row) => row.email.trim().toLowerCase() === email && Boolean(row.squadId && allowed.has(row.squadId)),
      )
    ) {
      emails.add(email);
    }
  }
  return {
    squads: registry.squads.filter((squad) => allowed.has(squad.id)),
    users: registry.users.filter((user) => {
      if (emails.has(user.email.trim().toLowerCase())) return true;
      const homeId = accessHomeSquadId(user);
      return Boolean(homeId && allowed.has(homeId));
    }),
    squadAccounts: registry.squadAccounts.filter((row) => Boolean(row.squadId && allowed.has(row.squadId))),
  };
};
