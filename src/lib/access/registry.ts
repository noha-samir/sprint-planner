import { CAPACITY_LEVELS, type CapacityLevel } from "@/lib/capacity/activities";
import type { PrismaClient, Prisma, UserRole as PrismaUserRole } from "@prisma/client";
import { createPrismaClient } from "@/lib/db/createPrismaClient";
import { prisma } from "@/lib/db/prisma";
import { PublicError } from "@/lib/http/publicError";
import { appEnv, authEnv } from "@/lib/config/env";
import { realignAccessUsersFromPersonHomes } from "@/lib/planner/setPersonHomeSquad";
import type { UserRole } from "./control";
import { ensureRosterAccessProfiles } from "./ensureRosterAccessProfiles";
import { ensureSquadLeadAccessProfiles } from "./ensureSquadLeadAccessProfile";
import { personTitleOrNull, type PersonTitle } from "./personTitle";
import { savedSquadIconOrNull } from "@/lib/ui/squadIcon";

export interface Squad {
  id: string;
  name: string;
  emEmail: string;
  /** Product manager emails for this squad (one or more). */
  pmEmails: string[];
  hidden?: boolean;
  /** Icon a super admin picked (one of SQUAD_ICON_CHOICES); null = automatic. Left out = keep the saved one. */
  icon?: string | null;
}

export interface UserAccount {
  email: string;
  role: UserRole;
  squadId: string | null;
  title?: PersonTitle | null;
  /** Verified Jira display name from Access Control. */
  jiraDisplayName?: string | null;
  /** False blocks sign-in. Missing means the account can sign in. */
  plannerAccess?: boolean;
  /** Soft-deleted users stay listed for cleanup but leave dropdowns. */
  deletedAt?: string | null;
  /** Borrow-only Access person with no home squad. */
  noHome?: boolean;
  /** ISO time of the last successful Jira name-and-email save. Null means Needs sync. */
  jiraSyncedAt?: string | null;
  /** Last failed Jira name-and-email lookup. Cleared on success. Clients cannot set this. */
  jiraSyncError?: string | null;
  /** Capacity level; null = needs a level. Saved only through `setUserLevel`, never by the registry save. */
  level?: CapacityLevel | null;
}

export interface AccessRegistry {
  squads: Squad[];
  users: UserAccount[];
  squadAccounts: UserAccount[];
}

/** Squad used when a row has none: DEFAULT_SQUAD_ID if set, else the first visible squad (see firstSquadId). */
const DEFAULT_SQUAD_ID = appEnv.defaultSquadId;

/** The configured default squad when it exists, else the first visible squad, else the first squad. */
const firstSquadId = (squads: Array<{ id: string; hidden?: boolean }>): string =>
  // DEFAULT_SQUAD_ID counts only while it names an existing squad (an old id must not be written back).
  (DEFAULT_SQUAD_ID && squads.some((item) => item.id === DEFAULT_SQUAD_ID) ? DEFAULT_SQUAD_ID : "") ||
  squads.find((item) => !item.hidden)?.id ||
  squads[0]?.id ||
  "squad";
const SUPER_ADMIN_EMAIL = authEnv.superAdminEmail;

const defaultRegistry = (): AccessRegistry => ({
  squads: [
    {
      id: DEFAULT_SQUAD_ID || "squad",
      name: "Squad",
      emEmail: SUPER_ADMIN_EMAIL || "admin@localhost",
      pmEmails: [],
    },
  ],
  users: SUPER_ADMIN_EMAIL
    ? [{ email: SUPER_ADMIN_EMAIL, role: "super_admin", squadId: null, plannerAccess: true }]
    : [],
  squadAccounts: [],
});

const normalizeEmail = (email: string) => email.trim().toLowerCase();

const normalizeSyncError = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, 300) : null;

const normalizeSyncedAt = (value: unknown): string | null => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  if (typeof value === "string" && value.trim()) return value.trim();
  return null;
};

const normalizePmEmails = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const emails = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => normalizeEmail(item))
    .filter(Boolean);
  return emails.filter((email, index, arr) => arr.indexOf(email) === index).slice(0, 20);
};
const normalizeSquadId = (squadId: string | null | undefined, fallback: string): string => {
  const normalized = (squadId ?? "").trim().toLowerCase();
  if (!normalized || normalized === "default") return fallback;
  return normalized;
};

const toPrismaRole = (role: UserRole): PrismaUserRole => {
  if (role === "super_admin" || role === "em" || role === "editor") {
    return role as PrismaUserRole;
  }
  return "reviewer";
};

const coerceRegistryRole = (role: unknown): UserRole => {
  if (role === "super_admin" || role === "em" || role === "editor" || role === "reviewer") return role;
  return "reviewer";
};

const normalizeRegistry = (value: AccessRegistry): AccessRegistry => {
  const fallback = defaultRegistry();
  const squads = value.squads
    .filter((item) => !!item && typeof item.id === "string" && typeof item.name === "string")
    .map((item) => ({
      id: normalizeSquadId(item.id, firstSquadId(value.squads)),
      name: item.name.trim() || "Unnamed Squad",
      emEmail: normalizeEmail(item.emEmail ?? ""),
      pmEmails: normalizePmEmails(item.pmEmails),
      hidden: Boolean(item.hidden),
      ...(item.icon === undefined ? {} : { icon: savedSquadIconOrNull(item.icon) }),
    }));
  const uniqueSquads = squads.filter(
    (squad, index, arr) => arr.findIndex((candidate) => candidate.id === squad.id) === index,
  );
  const users = value.users
    .filter((item) => !!item && typeof item.email === "string" && item.email.trim())
    .map((item) => {
      const role = coerceRegistryRole(item.role);
      return {
        email: normalizeEmail(item.email),
        role,
        squadId: item.squadId?.trim() ? normalizeSquadId(item.squadId, firstSquadId(uniqueSquads)) : null,
        title: personTitleOrNull(item.title),
        jiraDisplayName:
          typeof item.jiraDisplayName === "string" && item.jiraDisplayName.trim()
            ? item.jiraDisplayName.trim()
            : null,
        plannerAccess: item.plannerAccess !== false,
        deletedAt: normalizeSyncedAt(item.deletedAt),
        noHome: Boolean(item.noHome),
        jiraSyncedAt: normalizeSyncedAt(item.jiraSyncedAt),
        jiraSyncError: normalizeSyncError(item.jiraSyncError),
        level: (CAPACITY_LEVELS as readonly string[]).includes(item.level ?? "") ? (item.level as CapacityLevel) : null,
      };
    });
  const squadAccounts = value.squadAccounts
    .filter((item) => !!item && typeof item.email === "string" && item.email.trim())
    .map((item) => ({
      email: normalizeEmail(item.email),
      role: coerceRegistryRole(item.role),
      squadId: normalizeSquadId(item.squadId, firstSquadId(uniqueSquads)),
    }));
  if (SUPER_ADMIN_EMAIL && !users.some((user) => user.role === "super_admin")) {
    if (!users.some((user) => user.email === SUPER_ADMIN_EMAIL)) {
      users.push({
        email: SUPER_ADMIN_EMAIL,
        role: "super_admin",
        squadId: null,
        title: null,
        jiraDisplayName: null,
        plannerAccess: true,
        deletedAt: null,
        noHome: false,
        jiraSyncedAt: null,
        jiraSyncError: null,
        level: null,
      });
    }
  }
  return {
    squads: uniqueSquads.length > 0 ? uniqueSquads : fallback.squads,
    users: users.length > 0 ? users : fallback.users,
    squadAccounts,
  };
};

async function loadRegistryFromDb(): Promise<AccessRegistry | null> {
  const [squads, users, squadAccounts] = await Promise.all([
    prisma.squad.findMany({ orderBy: { id: "asc" } }),
    prisma.user.findMany({ orderBy: { email: "asc" } }),
    prisma.squadAccount.findMany({ orderBy: { email: "asc" } }),
  ]);
  if (squads.length === 0 && users.length === 0) {
    return null;
  }
  return {
    squads: squads.map((s) => {
      const pmEmails = Array.isArray((s as { pmEmails?: string[] }).pmEmails)
        ? ((s as { pmEmails?: string[] }).pmEmails as string[])
        : [];
      return {
        id: s.id,
        name: s.name,
        emEmail: s.emEmail,
        pmEmails,
        hidden: s.hidden,
        icon: savedSquadIconOrNull(s.icon),
      };
    }),
    users: users.map((u) => ({
      email: u.email,
      role: u.role as UserRole,
      squadId: u.squadId,
      title: personTitleOrNull(u.title),
      jiraDisplayName: u.jiraDisplayName?.trim() || null,
      plannerAccess: u.plannerAccess !== false,
      deletedAt: normalizeSyncedAt(u.deletedAt),
      noHome: Boolean(u.noHome),
      jiraSyncedAt: normalizeSyncedAt(u.jiraSyncedAt),
      jiraSyncError: normalizeSyncError(u.jiraSyncError),
      level: u.level ?? null,
    })),
    squadAccounts: squadAccounts.map((u) => ({
      email: u.email,
      role: u.role as UserRole,
      squadId: u.squadId,
    })),
  };
}

const allowBootstrap = (): boolean =>
  process.env.ALLOW_REGISTRY_BOOTSTRAP === "1" || process.env.ALLOW_REGISTRY_BOOTSTRAP === "true";

export const ACCESS_REGISTRY_CACHE_MS = 30_000;

type CachedAccessRegistry = { promise: Promise<AccessRegistry>; expiresAt: number };

const globalForAccessRegistry = globalThis as unknown as {
  accessRegistryCache?: CachedAccessRegistry | null;
};

/** Drop the cached registry so the next read hits Postgres. */
export const invalidateAccessRegistryCache = (): void => {
  globalForAccessRegistry.accessRegistryCache = null;
};

const loadAccessRegistry = async (): Promise<AccessRegistry> => {
  const fromDb = await loadRegistryFromDb();
  if (!fromDb) {
    if (!allowBootstrap()) {
      throw new Error(
        "Access registry is empty. Seed the database or set ALLOW_REGISTRY_BOOTSTRAP=1 for first boot.",
      );
    }
    const fallback = defaultRegistry();
    if (fallback.users.length === 0) {
      throw new Error("Cannot bootstrap registry without AUTH_SUPER_ADMIN_EMAIL.");
    }
    await writeAccessRegistry(fallback);
    return fallback;
  }
  return normalizeRegistry(fromDb);
};

/**
 * Load squads, users, and squadAccounts from Postgres (optionally bootstrap on first empty DB).
 * Cached per server process for ACCESS_REGISTRY_CACHE_MS; concurrent callers share one in-flight load
 * and failed loads are never cached. writeAccessRegistry invalidates the cache.
 * @returns A deep copy, so callers may mutate it without corrupting the cache.
 */
export const readAccessRegistry = async (options?: {
  /** Skip this instance's 30 s cache (used where the exact current state matters, e.g. the Access save check). */
  fresh?: boolean;
}): Promise<AccessRegistry> => {
  if (options?.fresh) invalidateAccessRegistryCache();
  const now = Date.now();
  let entry = globalForAccessRegistry.accessRegistryCache;
  if (!entry || entry.expiresAt <= now) {
    const created: CachedAccessRegistry = {
      promise: loadAccessRegistry(),
      expiresAt: now + ACCESS_REGISTRY_CACHE_MS,
    };
    globalForAccessRegistry.accessRegistryCache = created;
    created.promise.catch(() => {
      if (globalForAccessRegistry.accessRegistryCache === created) invalidateAccessRegistryCache();
    });
    entry = created;
  }
  return structuredClone(await entry.promise);
};

/**
 * Persist the access registry. Squads are never deleted (hide them instead) and people
 * missing from the payload are soft-deleted.
 * Always invalidates the readAccessRegistry cache, even when the write fails.
 */
export const writeAccessRegistry = async (registry: AccessRegistry): Promise<void> => {
  const normalized = normalizeRegistry(registry);

  try {
    await writeRegistryRows(normalized);
    // Squad EM / PM emails and roster PersonHome people get Access profiles when missing.
    await ensureSquadLeadAccessProfiles(normalized.squads);
    await ensureRosterAccessProfiles();
    // PersonHome owns home; rewrite User.squadId / noHome so registry cannot invent a divergent sit squad.
    // Preserve sit squad for squad leads who still have no PersonHome.
    await realignAccessUsersFromPersonHomes();
  } finally {
    invalidateAccessRegistryCache();
  }
};

const globalForRegistryDb = globalThis as unknown as { accessRegistryPrisma?: PrismaClient };

/**
 * Access writes use the direct database URL. The pooled URL drops interactive transactions.
 * Tests keep the shared Prisma mock.
 */
const registryDb = (): PrismaClient => {
  if (process.env.VITEST) return prisma;
  const url = process.env.DIRECT_URL?.trim();
  if (!url) return prisma;
  if (!globalForRegistryDb.accessRegistryPrisma) {
    globalForRegistryDb.accessRegistryPrisma = createPrismaClient(url);
  }
  return globalForRegistryDb.accessRegistryPrisma;
};

/** Upsert squads, update users in place, soft-delete missing users, and replace squadAccounts, in one transaction. */
const writeRegistryRows = async (normalized: AccessRegistry): Promise<void> => {
  await registryDb().$transaction(async (tx) => {
    // Squads: one read, then create the new ones in one statement and update only the ones that changed.
    const priorSquads = await tx.squad.findMany({
      select: { id: true, name: true, emEmail: true, pmEmails: true, hidden: true, icon: true },
    });
    const priorSquadById = new Map(priorSquads.map((row) => [row.id, row]));
    const newSquads: Prisma.SquadCreateManyInput[] = [];
    for (const squad of normalized.squads) {
      const fields = {
        name: squad.name,
        emEmail: squad.emEmail,
        pmEmails: squad.pmEmails,
        hidden: Boolean(squad.hidden),
        // Left out = keep the saved icon (older pages do not send it).
        ...(squad.icon === undefined ? {} : { icon: squad.icon }),
      };
      const prior = priorSquadById.get(squad.id);
      if (!prior) {
        newSquads.push({ id: squad.id, ...fields });
        continue;
      }
      const unchanged =
        prior.name === fields.name &&
        prior.emEmail === fields.emEmail &&
        prior.hidden === fields.hidden &&
        (fields.icon === undefined || prior.icon === fields.icon) &&
        JSON.stringify(prior.pmEmails) === JSON.stringify(fields.pmEmails);
      if (!unchanged) await tx.squad.update({ where: { id: squad.id }, data: fields });
    }
    if (newSquads.length > 0) await tx.squad.createMany({ data: newSquads });

    // Users are updated in place, never deleted and recreated: the row id is what Resource.userId
    // points at (ON DELETE SET NULL), and jiraAccountId / Jira sync state are not part of the registry payload.
    const priorUsers = await tx.user.findMany({
      select: {
        email: true,
        role: true,
        squadId: true,
        title: true,
        jiraDisplayName: true,
        plannerAccess: true,
        deletedAt: true,
        noHome: true,
      },
    });
    const priorByEmail = new Map(
      priorUsers.map((row) => [row.email.trim().toLowerCase(), row]),
    );

    const newUsers: Prisma.UserCreateManyInput[] = [];
    for (const user of normalized.users) {
      const prior = priorByEmail.get(user.email);
      const fields = {
        role: toPrismaRole(user.role),
        squadId: user.squadId,
        title: user.title ?? null,
        jiraDisplayName: user.jiraDisplayName ?? prior?.jiraDisplayName ?? null,
        plannerAccess: user.deletedAt ? false : user.plannerAccess !== false,
        deletedAt: user.deletedAt ? new Date(user.deletedAt) : prior?.deletedAt ?? null,
        noHome: Boolean(user.noHome),
      };
      if (!prior) {
        newUsers.push({ email: user.email, ...fields });
        continue;
      }
      const unchanged =
        prior.role === fields.role &&
        prior.squadId === fields.squadId &&
        prior.title === fields.title &&
        prior.jiraDisplayName === fields.jiraDisplayName &&
        prior.plannerAccess === fields.plannerAccess &&
        (prior.deletedAt?.getTime() ?? null) === (fields.deletedAt?.getTime() ?? null) &&
        prior.noHome === fields.noHome;
      if (!unchanged) {
        await tx.user.update({ where: { email: prior.email }, data: fields });
      }
    }
    if (newUsers.length > 0) {
      await tx.user.createMany({ data: newUsers });
    }

    const keepEmails = new Set(normalized.users.map((user) => user.email));
    const removedEmails = priorUsers
      .map((row) => row.email)
      .filter((email) => !keepEmails.has(email.trim().toLowerCase()));
    // People left out of the payload are soft-deleted, never erased: history and roster rows keep pointing at them.
    if (removedEmails.length > 0) {
      await tx.user.updateMany({
        where: { email: { in: removedEmails }, deletedAt: null },
        data: { deletedAt: new Date(), plannerAccess: false },
      });
    }

    await tx.squadAccount.deleteMany({});

    if (normalized.squadAccounts.length > 0) {
      await tx.squadAccount.createMany({
        data: normalized.squadAccounts.map((user) => ({
          email: user.email,
          role: toPrismaRole(user.role),
          squadId: user.squadId ?? firstSquadId(normalized.squads),
        })),
      });
    }
  }, { maxWait: 15_000, timeout: 20_000 });
};

/** Look up a provisioned account. Returns null when the email is not in the registry. */
/**
 * Resolve the primary User or SquadAccount row for an email, with a fallback squad id.
 */
export const resolveUserAccount = async (email: string): Promise<UserAccount | null> => {
  const normalized = normalizeEmail(email);
  const registry = await readAccessRegistry();
  const fallbackSquadId =
    registry.squads.find((item) => !item.hidden)?.id ?? firstSquadId(registry.squads);
  const user = registry.users.find((item) => item.email === normalized);
  const squadAccount = registry.squadAccounts.find((item) => item.email === normalized);
  if (user) {
    // Super admin opens every squad. Their stored squad is only where they sit on People.
    return { ...user, squadId: user.role === "super_admin" ? null : user.squadId ?? fallbackSquadId };
  }
  if (squadAccount) return { ...squadAccount, squadId: squadAccount.squadId ?? fallbackSquadId };
  return null;
};

/**
 * Turn Sprint Planner sign-in on or off for one Access user.
 * Leaves the Jira sync flag and error untouched, and does not call Jira.
 * @param email - Access email.
 * @param plannerAccess - True allows sign-in.
 */
export const setUserPlannerAccess = async (email: string, plannerAccess: boolean): Promise<void> => {
  const normalized = normalizeEmail(email);
  if (!normalized) return;
  await prisma.user.update({
    where: { email: normalized },
    data: { plannerAccess },
  });
  invalidateAccessRegistryCache();
};

/**
 * Set one person's capacity level (null clears it). Leaves everything else on the person untouched.
 * @param email - Access email.
 * @param level - The level, or null for "needs a level".
 */
export const setUserLevel = async (email: string, level: CapacityLevel | null): Promise<void> => {
  await prisma.user.update({ where: { email: normalizeEmail(email) }, data: { level } });
  invalidateAccessRegistryCache();
};

/** True when this Access user can act as a super admin right now (not removed, sign-in on). */
export const isActiveSuperAdmin = (user: Pick<UserAccount, "role" | "deletedAt" | "plannerAccess">): boolean =>
  user.role === "super_admin" && !user.deletedAt && user.plannerAccess !== false;

/**
 * Refuse a change that would leave nobody able to manage Access.
 * @param emails - The people being changed (old and new email when it changes).
 * @param staysActiveSuperAdmin - Whether that person is still an active super admin after the change.
 * @throws PublicError 400 when no other active super admin exists.
 */
export const assertActiveSuperAdminRemains = async (
  emails: string[],
  staysActiveSuperAdmin: boolean,
): Promise<void> => {
  if (staysActiveSuperAdmin) return;
  const changed = [...new Set(emails.map(normalizeEmail).filter(Boolean))];
  const current = await prisma.user.findMany({
    where: { email: { in: changed } },
    select: { role: true, deletedAt: true, plannerAccess: true },
  });
  if (!current.some((user) => isActiveSuperAdmin({ ...user, deletedAt: user.deletedAt?.toISOString() ?? null }))) {
    return;
  }
  const others = await prisma.user.count({
    where: { role: "super_admin", deletedAt: null, plannerAccess: true, email: { notIn: changed } },
  });
  if (others === 0) throw new PublicError("At least one active Super Admin must remain.", 400);
};

/**
 * Everything about a person that decides what they may open: role, sign-in flag, home squad,
 * removed flag, and squad roles. Two equal snapshots mean their session can stay as it is.
 * @param email - Access email.
 * @returns A comparable string, or null when the person is not in Access.
 */
export const readAccessSnapshot = async (email: string): Promise<string | null> => {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const [user, accounts] = await Promise.all([
    prisma.user.findUnique({
      where: { email: normalized },
      select: { role: true, plannerAccess: true, squadId: true, deletedAt: true },
    }),
    prisma.squadAccount.findMany({ where: { email: normalized }, select: { squadId: true, role: true } }),
  ]);
  if (!user) return null;
  const roles = accounts.map((row) => `${row.squadId}:${row.role}`).sort();
  return JSON.stringify([user.role, user.plannerAccess, user.squadId, Boolean(user.deletedAt), roles]);
};

/**
 * Soft-delete an Access user: mark Removed, turn off sign-in, keep the row for cleanup.
 * @param email - Access email.
 */
export const softDeleteAccessUser = async (email: string): Promise<void> => {
  const normalized = normalizeEmail(email);
  if (!normalized) return;
  await prisma.user.update({
    where: { email: normalized },
    data: { deletedAt: new Date(), plannerAccess: false },
  });
  invalidateAccessRegistryCache();
};

