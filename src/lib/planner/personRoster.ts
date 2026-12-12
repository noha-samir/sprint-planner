import { assignAccessTitle, placeAccessProfile } from "@/lib/access/grantReviewerAccess";
import { syncRosterNameToJira } from "@/lib/access/syncAccessJiraName";
import { personTitleOrNull, type PersonTitle } from "@/lib/access/personTitle";
import { prisma } from "@/lib/db/prisma";
import { sanitizeSquadKey } from "@/lib/authz/permissions";
import { placementForAccess } from "./personAccess";
import { borrowedHomeSquadLabel, canBorrowHomeOntoSquad } from "./noHomeBorrow";
import { personIsTracked } from "./personPlacement";
import { duplicateHomeAccounts, expandDateRange } from "./personCapacity";
import { mirrorAccessUserHome, resolveAccessEmailForAccount } from "./setPersonHomeSquad";

export class PersonMembershipError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

const squadNameById = async (ids: string[]): Promise<Map<string, string>> => {
  if (ids.length === 0) return new Map();
  const squads = await prisma.squad.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
  });
  return new Map(squads.map((squad) => [squad.id, squad.name]));
};

/**
 * Accounts saved on more than one squad that still need a super admin to pick a home.
 */
export const listDuplicateHomes = async () => {
  const [maps, homes] = await Promise.all([
    prisma.jiraAssigneeMap.findMany({
      select: { jiraAccountId: true, squadId: true, resourceName: true },
    }),
    prisma.personHome.findMany({ select: { jiraAccountId: true } }),
  ]);
  const names = await squadNameById([...new Set(maps.map((row) => row.squadId))]);
  const groups = duplicateHomeAccounts(
    maps.map((row) => ({
      accountId: row.jiraAccountId,
      squadId: row.squadId,
      squadName: names.get(row.squadId) ?? row.squadId,
      resourceName: row.resourceName,
    })),
    new Set(homes.map((row) => row.jiraAccountId)),
  );
  return groups.map((group) => ({
    accountId: group[0]?.accountId ?? "",
    resourceName: group[0]?.resourceName ?? "",
    squads: group.map((row) => ({
      squadId: row.squadId,
      squadName: row.squadName,
      resourceName: row.resourceName,
    })),
  }));
};

/**
 * Record the home squad a super admin picked. Other squads that already have this account become borrows.
 * @param accountId - Jira account id.
 * @param squadId - Squad that should own the person.
 */
export const choosePersonHome = async (accountId: string, squadId: string) => {
  const safe = sanitizeSquadKey(squadId);
  const account = accountId.trim();
  if (!safe || !account) {
    throw new PersonMembershipError("Choose a squad and a person.", 400);
  }
  const maps = await prisma.jiraAssigneeMap.findMany({
    where: { jiraAccountId: account },
  });
  const chosen = maps.find((row) => row.squadId === safe);
  if (!chosen) {
    throw new PersonMembershipError("That person is not on the squad you picked.", 404);
  }
  await prisma.personHome.upsert({
    where: { jiraAccountId: account },
    create: { jiraAccountId: account, squadId: safe, resourceName: chosen.resourceName },
    update: { squadId: safe, resourceName: chosen.resourceName },
  });
  for (const other of maps) {
    if (other.squadId === safe) continue;
    await prisma.personBorrow.upsert({
      where: {
        homeAccountId_borrowingSquadId: { homeAccountId: account, borrowingSquadId: other.squadId },
      },
      create: {
        homeAccountId: account,
        borrowingSquadId: other.squadId,
        resourceName: other.resourceName,
      },
      update: { resourceName: other.resourceName },
    });
  }
  await mirrorAccessUserHome(account);
};

/**
 * Block a second home squad, or attach a borrow, when a Jira user is added to a roster.
 * @param squadId - Squad that is open.
 * @param accountId - Jira account id.
 * @param resourceName - Display name saved on this squad.
 * @param intent - home creates membership; borrow only links an existing home person.
 */
export const recordMembershipOnAdd = async (
  squadId: string,
  accountId: string,
  resourceName: string,
  intent: "home" | "borrow",
): Promise<{ typeFromHome: string | null }> => {
  const safe = sanitizeSquadKey(squadId);
  const account = accountId.trim();
  const name = resourceName.trim();
  if (!safe || !account || !name) {
    throw new PersonMembershipError("Missing squad, account, or name.", 400);
  }
  const maps = await prisma.jiraAssigneeMap.findMany({ where: { jiraAccountId: account } });
  let home = await prisma.personHome.findUnique({
    where: { jiraAccountId: account },
    include: { squad: { select: { id: true, name: true } } },
  });
  if (!home && maps.length === 1) {
    const only = maps[0];
    if (!only) {
      throw new PersonMembershipError("This person has no home squad yet. Add them as a home member first.");
    }
    home = await prisma.personHome.create({
      data: { jiraAccountId: account, squadId: only.squadId, resourceName: only.resourceName },
      include: { squad: { select: { id: true, name: true } } },
    });
    await mirrorAccessUserHome(account);
  }
  if (!home && maps.length > 1) {
    throw new PersonMembershipError(
      "This person is on more than one squad. A super admin must pick the home squad first.",
    );
  }
  if (intent === "borrow") {
    const borrowCheck = canBorrowHomeOntoSquad(home, safe);
    if (!borrowCheck.ok) {
      if (borrowCheck.reason === "missing") {
        throw new PersonMembershipError("This person has no home squad yet. Add them as a home member first.");
      }
      throw new PersonMembershipError(`"${name}" already belongs to this squad.`);
    }
    await prisma.personBorrow.upsert({
      where: {
        homeAccountId_borrowingSquadId: { homeAccountId: account, borrowingSquadId: safe },
      },
      create: { homeAccountId: account, borrowingSquadId: safe, resourceName: name },
      update: { resourceName: name },
    });
    const homeResource = home!.squadId
      ? await prisma.resource.findFirst({
          where: { squadId: home!.squadId, name: home!.resourceName },
          select: { type: true },
        })
      : null;
    return { typeFromHome: homeResource?.type ?? null };
  }
  if (home && home.squadId && home.squadId !== safe) {
    throw new PersonMembershipError(
      `"${home.resourceName}" already belongs to ${home.squad?.name ?? home.squadId}. Add them from Other squads to borrow them.`,
    );
  }
  if (home && home.squadId === safe) {
    throw new PersonMembershipError(`"${name}" is already on this squad.`);
  }
  if (home && !home.squadId) {
    throw new PersonMembershipError(
      `"${home.resourceName}" is borrow-only with no home. Borrow them onto this squad instead of adding as home.`,
    );
  }
  await prisma.personHome.create({
    data: { jiraAccountId: account, squadId: safe, resourceName: name },
  });
  await mirrorAccessUserHome(account);
  return { typeFromHome: null };
};

/**
 * Drop home membership or a borrow when the person is removed from this squad.
 * @param squadId - Squad that is open.
 * @param accountIds - Jira accounts whose roster rows were removed.
 */
export const releaseMembership = async (squadId: string, accountIds: string[]) => {
  const safe = sanitizeSquadKey(squadId);
  const ids = accountIds.map((id) => id.trim()).filter(Boolean);
  if (!safe || ids.length === 0) return;
  await prisma.personBorrow.deleteMany({
    where: { borrowingSquadId: safe, homeAccountId: { in: ids } },
  });
  const removedHomes = await prisma.personHome.findMany({
    where: { squadId: safe, jiraAccountId: { in: ids } },
    select: { jiraAccountId: true },
  });
  await prisma.personHome.deleteMany({
    where: { squadId: safe, jiraAccountId: { in: ids } },
  });
  // Clear Access sit squad when home membership on this squad is dropped.
  for (const row of removedHomes) {
    const email = await resolveAccessEmailForAccount(row.jiraAccountId);
    if (!email) continue;
    await prisma.user.updateMany({
      where: { email },
      data: { squadId: null, noHome: false },
    });
  }
};

/**
 * Give a home squad to each Jira account that is saved on exactly one squad.
 * Accounts on more than one squad stay unresolved until a super admin picks.
 */
let ensuredHomes: Promise<void> | null = null;

const ensureSingleSquadHomes = async () => {
  const [maps, homes] = await Promise.all([
    prisma.jiraAssigneeMap.findMany({
      select: { jiraAccountId: true, squadId: true, resourceName: true },
    }),
    prisma.personHome.findMany({ select: { jiraAccountId: true } }),
  ]);
  const known = new Set(homes.map((row) => row.jiraAccountId));
  const byAccount = new Map<string, { squadId: string; resourceName: string }[]>();
  for (const row of maps) {
    const list = byAccount.get(row.jiraAccountId) ?? [];
    if (!list.some((item) => item.squadId === row.squadId)) {
      list.push({ squadId: row.squadId, resourceName: row.resourceName });
    }
    byAccount.set(row.jiraAccountId, list);
  }
  const creates: Array<{ jiraAccountId: string; squadId: string; resourceName: string }> = [];
  for (const [accountId, list] of byAccount) {
    const only = list[0];
    if (known.has(accountId) || list.length !== 1 || !only) continue;
    creates.push({ jiraAccountId: accountId, squadId: only.squadId, resourceName: only.resourceName });
  }
  if (creates.length === 0) return;
  await prisma.personHome.createMany({ data: creates, skipDuplicates: true });
  for (const row of creates) {
    await mirrorAccessUserHome(row.jiraAccountId);
  }
};

const ensureSingleSquadHomesOnce = () => {
  if (!ensuredHomes) {
    ensuredHomes = ensureSingleSquadHomes().catch((error) => {
      ensuredHomes = null;
      throw error;
    });
  }
  return ensuredHomes;
};

/**
 * People on the open squad: home vs borrow, vacations, and hours lent to other squads.
 * @param squadId - Squad that is open.
 * @param options - Super admins also receive accounts that still need a home squad.
 */
export const loadSquadPeople = async (squadId: string, options?: { includeDuplicates?: boolean }) => {
  const safe = sanitizeSquadKey(squadId);
  if (!safe) return { people: [], duplicates: [] };
  await ensureSingleSquadHomesOnce();
  const [homes, borrows, duplicates] = await Promise.all([
    prisma.personHome.findMany({
      where: { squadId: safe },
      include: { vacations: true, squad: { select: { name: true } } },
    }),
    prisma.personBorrow.findMany({
      where: { borrowingSquadId: safe },
      include: { home: { include: { squad: { select: { id: true, name: true } } } } },
    }),
    options?.includeDuplicates ? listDuplicateHomes() : Promise.resolve([]),
  ]);

  const homeAccounts = homes.map((home) => home.jiraAccountId);
  const lentBorrows =
    homeAccounts.length === 0
      ? []
      : await prisma.personBorrow.findMany({
          where: { homeAccountId: { in: homeAccounts } },
        });
  const lentResources =
    lentBorrows.length === 0
      ? []
      : await prisma.resource.findMany({
          where: {
            OR: lentBorrows.map((row) => ({
              squadId: row.borrowingSquadId,
              name: row.resourceName,
            })),
          },
          select: { squadId: true, name: true, ourSquadHours: true },
        });
  const joinHoursByBorrow = new Map(
    lentResources.map((row) => [`${row.squadId}\0${row.name}`, Math.max(0, row.ourSquadHours ?? 0)]),
  );
  const lentByAccount = new Map<string, number>();
  for (const borrow of lentBorrows) {
    const hours = joinHoursByBorrow.get(`${borrow.borrowingSquadId}\0${borrow.resourceName}`) ?? 0;
    lentByAccount.set(borrow.homeAccountId, (lentByAccount.get(borrow.homeAccountId) ?? 0) + hours);
  }

  const people = [
    ...homes.map((home) => ({
      accountId: home.jiraAccountId,
      name: home.resourceName,
      borrowed: false,
      homeSquadId: home.squadId ?? "",
      homeSquadName: borrowedHomeSquadLabel(home.squad?.name),
      lentHours: lentByAccount.get(home.jiraAccountId) ?? 0,
      vacations: home.vacations.map((row) => ({
        id: row.id,
        startDate: row.startDate,
        endDate: row.endDate,
      })),
    })),
    ...borrows.map((borrow) => ({
      accountId: borrow.homeAccountId,
      name: borrow.resourceName,
      borrowed: true,
      homeSquadId: borrow.home.squad?.id ?? "",
      homeSquadName: borrowedHomeSquadLabel(borrow.home.squad?.name),
      lentHours: 0,
      vacations: [] as Array<{ id: string; startDate: string; endDate: string }>,
    })),
  ];

  const emAccountId = squadEmAccountId(safe);
  const accountIds = [...new Set(people.map((person) => person.accountId))];
  const links =
    accountIds.length === 0
      ? []
      : await prisma.jiraAccount.findMany({
          where: { accountId: { in: accountIds } },
          select: { accountId: true, email: true },
        });
  const emails = [...new Set(links.map((row) => row.email.trim().toLowerCase()).filter(Boolean))];
  const [accessUsers, extraMemberships] = await Promise.all([
    emails.length === 0
      ? Promise.resolve([])
      : prisma.user.findMany({
          where: { email: { in: emails } },
          select: {
            email: true,
            role: true,
            squadId: true,
            title: true,
            jiraSyncedAt: true,
            jiraSyncError: true,
            deletedAt: true,
            jiraDisplayName: true,
          },
        }),
    emails.length === 0
      ? Promise.resolve([])
      : prisma.squadAccount.findMany({
          where: { email: { in: emails } },
          select: { email: true, squadId: true },
        }),
  ]);
  const squadNames = await squadNameById([
    ...new Set(accessUsers.flatMap((user) => (user.squadId ? [user.squadId] : []))),
  ]);
  const emailsByAccount = new Map<string, string[]>();
  for (const link of links) {
    const email = link.email.trim().toLowerCase();
    if (!email) continue;
    const list = emailsByAccount.get(link.accountId) ?? [];
    list.push(email);
    emailsByAccount.set(link.accountId, list);
  }
  const userByEmail = new Map(accessUsers.map((user) => [user.email.trim().toLowerCase(), user]));
  const extrasByEmail = new Map<string, string[]>();
  for (const row of extraMemberships) {
    const email = row.email.trim().toLowerCase();
    const list = extrasByEmail.get(email) ?? [];
    list.push(row.squadId);
    extrasByEmail.set(email, list);
  }
  const placed = people.map((person) => {
    const personEmails = emailsByAccount.get(person.accountId) ?? [];
    const users = personEmails.flatMap((email) => {
      const user = userByEmail.get(email);
      if (!user) return [];
      return [{
        role: user.role,
        squadId: user.squadId,
        title: personTitleOrNull(user.title),
        jiraSyncedAt: user.jiraSyncedAt,
        jiraSyncError: user.jiraSyncError,
      }];
    });
    const extraSquadIds = [...new Set(personEmails.flatMap((email) => extrasByEmail.get(email) ?? []))];
    const superUser = users.find((user) => user.role === "super_admin") ?? null;
    const otherUser = users.find((user) => user.role !== "super_admin") ?? null;
    const placedUser = (superUser?.squadId ? superUser : null) ?? (otherUser?.squadId ? otherUser : null) ?? superUser ?? otherUser;
    const accessRole = superUser ? "super_admin" : otherUser?.role ?? null;
    const placement = placementForAccess(safe, users, extraSquadIds, squadNames);
    const accessSquadId = placedUser?.squadId ?? null;
    const syncUser = users.find((user) => user.jiraSyncedAt) ?? users.find((user) => user.jiraSyncError) ?? null;
    const removed = personEmails.some((email) => Boolean(userByEmail.get(email)?.deletedAt));
    return {
      ...person,
      ...placement,
      accessSquadId,
      accessRole,
      hasAccessProfile: users.length > 0,
      jiraSynced: Boolean(syncUser?.jiraSyncedAt),
      jiraSyncError: syncUser?.jiraSyncedAt ? null : syncUser?.jiraSyncError ?? null,
      tracked: personIsTracked(placement.accessTitle, accessSquadId),
      removed,
      headerOnly: false,
    };
  });

  const followRows = await prisma.squadAccount.findMany({
    where: { squadId: safe },
    select: { email: true },
  });
  const followEmails = [...new Set(followRows.map((row) => row.email.trim().toLowerCase()).filter(Boolean))];
  const followUsers =
    followEmails.length === 0
      ? []
      : await prisma.user.findMany({
          where: {
            email: { in: followEmails },
            title: "Senior Engineering Manager",
            OR: [{ squadId: null }, { squadId: { not: safe } }],
          },
          select: {
            email: true,
            title: true,
            deletedAt: true,
            jiraDisplayName: true,
            jiraSyncedAt: true,
            jiraSyncError: true,
            role: true,
          },
        });
  const followLinks =
    followUsers.length === 0
      ? []
      : await prisma.jiraAccount.findMany({
          where: { email: { in: followUsers.map((user) => user.email) } },
          select: { email: true, accountId: true },
        });
  const followByEmail = new Map(followLinks.map((row) => [row.email.trim().toLowerCase(), row]));
  const knownAccounts = new Set(placed.map((person) => person.accountId));
  const squadLabel =
    (await prisma.squad.findUnique({ where: { id: safe }, select: { name: true } }))?.name ?? safe;
  for (const user of followUsers) {
    const link = followByEmail.get(user.email.trim().toLowerCase());
    const accountId = link?.accountId?.trim();
    if (!accountId || knownAccounts.has(accountId)) continue;
    knownAccounts.add(accountId);
    placed.push({
      accountId,
      name: user.jiraDisplayName?.trim() || user.email,
      borrowed: false,
      homeSquadId: "",
      homeSquadName: "Follow-up",
      lentHours: 0,
      vacations: [],
      onSquadAccess: true,
      accessSquadName: squadLabel,
      accessTitle: "Senior Engineering Manager",
      accessSquadId: null,
      accessRole: user.role,
      hasAccessProfile: true,
      jiraSynced: Boolean(user.jiraSyncedAt),
      jiraSyncError: user.jiraSyncedAt ? null : user.jiraSyncError,
      tracked: true,
      removed: Boolean(user.deletedAt),
      headerOnly: true,
    });
  }

  return { people: placed, duplicates, emAccountId: await emAccountId };
};

/**
 * Add or move this person's Access profile onto a squad. A new profile cannot sign in.
 * @param accountId - Jira account id.
 * @param squadId - Squad chosen on the People page.
 * @returns Whether the Access row was created, whether sign-in is on, and the squad name.
 */
export const placePersonOnAccessSquad = async (accountId: string, squadId: string) => {
  const account = accountId.trim();
  const squad = sanitizeSquadKey(squadId);
  if (!account || !squad) throw new PersonMembershipError("Choose a squad and a person.", 400);
  const squadRow = await prisma.squad.findUnique({
    where: { id: squad },
    select: { id: true, name: true },
  });
  if (!squadRow) throw new PersonMembershipError("That squad does not exist.", 404);
  const home = await prisma.personHome.findUnique({
    where: { jiraAccountId: account },
    select: { resourceName: true },
  });
  const borrow = home
    ? null
    : await prisma.personBorrow.findFirst({
        where: { homeAccountId: account },
        select: { resourceName: true },
      });
  const map = await prisma.jiraAssigneeMap.findFirst({
    where: { jiraAccountId: account },
    select: { squadId: true, resourceName: true },
  });
  const name = home?.resourceName || borrow?.resourceName || map?.resourceName || "person";
  let syncedAccount = account;
  let displayName = name;
  let renames: Array<{ squadId: string; from: string; to: string }> = [];
  try {
    const synced = await syncRosterNameToJira(account, name, squad);
    syncedAccount = synced.accountId;
    displayName = synced.displayName;
    renames = synced.renames;
  } catch {
    // The squad still has to be saved when Jira cannot rename this person.
  }
  try {
    const placed = await placeAccessProfile(squad, syncedAccount, displayName, null);
    return { ...placed, squadName: squadRow.name, jiraName: displayName, renames };
  } catch (error) {
    const status = typeof (error as { status?: number }).status === "number" ? (error as { status: number }).status : 400;
    const message = error instanceof Error ? error.message : "Could not add this person to Access.";
    throw new PersonMembershipError(message, status);
  }
};

/**
 * Save the Access title for the person linked to this Jira account.
 * Creates the Access row when it is missing, with Sprint Planner access off.
 * @param squadId - Squad that is open. A home squad already stored for this account is used instead.
 * @param accountId - Jira account id.
 * @param title - Full people title, including Senior Engineering Manager.
 */
export const savePersonTitle = async (squadId: string, accountId: string, title: PersonTitle) => {
  const account = accountId.trim();
  const openSquad = sanitizeSquadKey(squadId);
  if (!account || !openSquad) throw new PersonMembershipError("Missing person.", 400);
  const home = await prisma.personHome.findUnique({
    where: { jiraAccountId: account },
    select: { squadId: true, resourceName: true },
  });
  const borrow = home
    ? null
    : await prisma.personBorrow.findFirst({
        where: { homeAccountId: account },
        select: { resourceName: true },
      });
  try {
    await assignAccessTitle(home?.squadId || openSquad, account, title, home?.resourceName || borrow?.resourceName || "person");
  } catch (error) {
    const status = typeof (error as { status?: number }).status === "number" ? (error as { status: number }).status : 400;
    const message = error instanceof Error ? error.message : "Could not save the title.";
    throw new PersonMembershipError(message, status);
  }
};

/**
 * Jira account of this squad's engineering manager, when they have signed in.
 * @param squadId - Open squad.
 */
const squadEmAccountId = async (squadId: string): Promise<string | null> => {
  const squad = await prisma.squad.findUnique({
    where: { id: squadId },
    select: { emEmail: true },
  });
  const email = squad?.emEmail?.trim().toLowerCase() ?? "";
  if (!email) return null;
  const account = await prisma.jiraAccount.findUnique({
    where: { email },
    select: { accountId: true },
  });
  const accountId = account?.accountId?.trim() ?? "";
  return accountId || null;
};

/**
 * Save a full-day vacation on a home person of this squad.
 * @param squadId - Home squad.
 * @param accountId - Jira account id of the home person.
 * @param startDate - First day off.
 * @param endDate - Last day off.
 */
export const addPersonVacation = async (
  squadId: string,
  accountId: string,
  startDate: string,
  endDate: string,
) => {
  const safe = sanitizeSquadKey(squadId);
  const account = accountId.trim();
  if (!safe || !account) throw new PersonMembershipError("Missing person.", 400);
  if (expandDateRange(startDate, endDate).length === 0) {
    throw new PersonMembershipError("Enter a start date and an end date.", 400);
  }
  const home = await prisma.personHome.findFirst({
    where: { squadId: safe, jiraAccountId: account },
  });
  if (!home) {
    throw new PersonMembershipError("Days off are entered on the home squad only.", 400);
  }
  return prisma.personVacation.create({
    data: { jiraAccountId: home.jiraAccountId, startDate, endDate },
  });
};

/**
 * Home account that owns a vacation row, used to check who may edit it.
 * @param vacationId - Vacation row id.
 */
export const loadVacationOwner = async (vacationId: string) => {
  const id = vacationId.trim();
  if (!id) return null;
  const row = await prisma.personVacation.findUnique({
    where: { id },
    include: { home: true },
  });
  if (!row) return null;
  return { accountId: row.jiraAccountId, squadId: row.home.squadId };
};

/**
 * Change the dates of a vacation that belongs to a home person of this squad.
 * @param squadId - Home squad.
 * @param vacationId - Vacation row id.
 * @param startDate - First day off.
 * @param endDate - Last day off.
 */
export const updatePersonVacation = async (
  squadId: string,
  vacationId: string,
  startDate: string,
  endDate: string,
) => {
  const safe = sanitizeSquadKey(squadId);
  if (!safe || !vacationId.trim()) throw new PersonMembershipError("Missing vacation.", 400);
  if (expandDateRange(startDate, endDate).length === 0) {
    throw new PersonMembershipError("Enter a start date and an end date.", 400);
  }
  const owner = await loadVacationOwner(vacationId);
  if (!owner || owner.squadId !== safe) {
    throw new PersonMembershipError("That vacation is not on this squad.", 404);
  }
  return prisma.personVacation.update({
    where: { id: vacationId },
    data: { startDate, endDate },
  });
};

/**
 * Remove one vacation row when it belongs to a home person of this squad.
 * @param squadId - Home squad.
 * @param vacationId - Vacation row id.
 */
export const deletePersonVacation = async (squadId: string, vacationId: string) => {
  const safe = sanitizeSquadKey(squadId);
  if (!safe || !vacationId.trim()) return;
  const row = await prisma.personVacation.findUnique({
    where: { id: vacationId },
    include: { home: true },
  });
  if (!row || row.home.squadId !== safe) {
    throw new PersonMembershipError("That vacation is not on this squad.", 404);
  }
  await prisma.personVacation.delete({ where: { id: vacationId } });
};

/**
 * Keep stored names aligned when Jira renames a roster person.
 * @param squadId - Squad whose roster was renamed.
 * @param from - Previous roster name.
 * @param to - Jira display name.
 */
export const renamePersonMembership = async (squadId: string, from: string, to: string) => {
  const safe = sanitizeSquadKey(squadId);
  if (!safe || !from.trim() || !to.trim() || from === to) return;
  await prisma.personHome.updateMany({
    where: { squadId: safe, resourceName: from },
    data: { resourceName: to },
  });
  await prisma.personBorrow.updateMany({
    where: { borrowingSquadId: safe, resourceName: from },
    data: { resourceName: to },
  });
};
