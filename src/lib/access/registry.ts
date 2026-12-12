import { PrismaClient, type Prisma, type UserRole as PrismaUserRole } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { appEnv, authEnv } from "@/lib/config/env";
import { realignAccessUsersFromPersonHomes } from "@/lib/planner/setPersonHomeSquad";
import type { UserRole } from "./control";
import { ensureRosterAccessProfiles } from "./ensureRosterAccessProfiles";
import { ensureSquadLeadAccessProfiles } from "./ensureSquadLeadAccessProfile";
import { personTitleOrNull, type PersonTitle } from "./personTitle";

export interface Squad {
  id: string;
  name: string;
  emEmail: string;
  /** Product manager emails for this squad (one or more). */
  pmEmails: string[];
  hidden?: boolean;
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
}

export interface AccessRegistry {
  squads: Squad[];
  users: UserAccount[];
  squadAccounts: UserAccount[];
}

const DEFAULT_SQUAD_ID = appEnv.defaultSquadId;
const SUPER_ADMIN_EMAIL = authEnv.superAdminEmail;

const defaultRegistry = (): AccessRegistry => ({
  squads: [
    {
      id: DEFAULT_SQUAD_ID,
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
const normalizeSquadId = (squadId: string | null | undefined): string => {
  const normalized = (squadId ?? "").trim().toLowerCase();
  if (!normalized || normalized === "default") {
    return DEFAULT_SQUAD_ID;
  }
  if (normalized === "ventures") {
    return DEFAULT_SQUAD_ID;
  }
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
      id: normalizeSquadId(item.id),
      name: item.name.trim() || "Unnamed Squad",
      emEmail: normalizeEmail(item.emEmail ?? ""),
      pmEmails: normalizePmEmails(item.pmEmails),
      hidden: Boolean(item.hidden),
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
        squadId: item.squadId?.trim() ? normalizeSquadId(item.squadId) : null,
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
      };
    });
  const squadAccounts = value.squadAccounts
    .filter((item) => !!item && typeof item.email === "string" && item.email.trim())
    .map((item) => ({
      email: normalizeEmail(item.email),
      role: coerceRegistryRole(item.role),
      squadId: normalizeSquadId(item.squadId),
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
    await writeAccessRegistry(fallback, { allowSquadDeletion: false });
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
export const readAccessRegistry = async (): Promise<AccessRegistry> => {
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

export type WriteAccessRegistryOptions = {
  /** When true, squads missing from the payload are hard-deleted (cascade). Default false. */
  allowSquadDeletion?: boolean;
};

/**
 * Persist the access registry. By default does not hard-delete missing squads.
 * Always invalidates the readAccessRegistry cache, even when the write fails.
 */
export const writeAccessRegistry = async (
  registry: AccessRegistry,
  options?: WriteAccessRegistryOptions,
): Promise<void> => {
  const normalized = normalizeRegistry(registry);
  const allowSquadDeletion = Boolean(options?.allowSquadDeletion);

  try {
    await writeRegistryRows(normalized, allowSquadDeletion);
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
    globalForRegistryDb.accessRegistryPrisma = new PrismaClient({
      datasourceUrl: url,
      log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    });
  }
  return globalForRegistryDb.accessRegistryPrisma;
};

/** Replace users/squadAccounts and upsert squads in one transaction (optionally deleting missing squads). */
const writeRegistryRows = async (
  normalized: AccessRegistry,
  allowSquadDeletion: boolean,
): Promise<void> => {
  await registryDb().$transaction(async (tx) => {
    for (const squad of normalized.squads) {
      await tx.squad.upsert({
        where: { id: squad.id },
        create: {
          id: squad.id,
          name: squad.name,
          emEmail: squad.emEmail,
          pmEmails: squad.pmEmails,
          hidden: Boolean(squad.hidden),
        },
        update: {
          name: squad.name,
          emEmail: squad.emEmail,
          pmEmails: squad.pmEmails,
          hidden: Boolean(squad.hidden),
        },
      });
    }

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
    if (removedEmails.length > 0) {
      await tx.user.deleteMany({ where: { email: { in: removedEmails } } });
    }

    await tx.squadAccount.deleteMany({});

    if (allowSquadDeletion) {
      const keepSquadIds = normalized.squads.map((s) => s.id);
      if (keepSquadIds.length > 0) {
        await tx.squad.deleteMany({
          where: { id: { notIn: keepSquadIds } },
        });
      }
    }

    if (normalized.squadAccounts.length > 0) {
      await tx.squadAccount.createMany({
        data: normalized.squadAccounts.map((user) => ({
          email: user.email,
          role: toPrismaRole(user.role),
          squadId: user.squadId ?? DEFAULT_SQUAD_ID,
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
    registry.squads.find((item) => !item.hidden)?.id ?? registry.squads[0]?.id ?? DEFAULT_SQUAD_ID;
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

/**
 * Permanently delete an Access user and their follow-up squad rows.
 * Leaves Jira account / PersonHome so roster history can be cleaned separately.
 * @param email - Access email.
 */
export const hardDeleteAccessUser = async (email: string): Promise<void> => {
  const normalized = normalizeEmail(email);
  if (!normalized) return;
  await prisma.$transaction(async (tx) => {
    await tx.squadAccount.deleteMany({ where: { email: normalized } });
    await tx.user.delete({ where: { email: normalized } });
  });
  invalidateAccessRegistryCache();
};
