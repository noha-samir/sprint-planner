import { upsertJiraAccount } from "@/lib/authz/jiraAccountsStore";
import { prisma } from "@/lib/db/prisma";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { fetchJiraUserByAccountId } from "@/lib/integrations/jira/userSearch";
import { mirrorAccessUserHome } from "@/lib/planner/setPersonHomeSquad";
import { invalidateAccessRegistryCache } from "./registry";
import type { PersonTitle } from "./personTitle";
import { isPendingAccessEmail, pendingAccessEmail } from "./pendingAccessEmail";

/**
 * Home squad mirrored onto Access from PersonHome (null when borrow-only or missing).
 */
const homeSquadForAccount = async (accountId: string) => {
  const home = await prisma.personHome.findUnique({
    where: { jiraAccountId: accountId },
    select: { squadId: true },
  });
  return {
    squadId: home?.squadId ?? null,
    noHome: Boolean(home && !home.squadId),
    hasHomeRow: Boolean(home),
  };
};

/**
 * Email stored for this Jira account, promoting a stand-in address when Jira returns a real one.
 * @param squadId - Squad whose Jira site can look the account up.
 * @param accountId - Jira account id.
 * @param name - Roster name, used only for a stand-in email.
 * @returns The Access email and the previous email when it changed.
 */
const prepareAccessEmail = async (
  squadId: string,
  accountId: string,
  name: string,
  requireRealEmail = false,
  providedEmail: string | null = null,
): Promise<{ email: string; previousEmail: string }> => {
  const provided = providedEmail?.trim().toLowerCase() ?? "";
  if (provided && (!provided.includes("@") || isPendingAccessEmail(provided))) {
    throw Object.assign(new Error("Enter a real email for this person."), { status: 400 });
  }
  const linked = await prisma.jiraAccount.findFirst({
    where: { accountId },
    select: { email: true },
  });
  let jiraEmail = "";
  try {
    const credentials = await requireJiraApiCredentials(squadId);
    const jiraUser = await fetchJiraUserByAccountId(credentials, accountId);
    jiraEmail = jiraUser?.email?.trim().toLowerCase() ?? "";
    if (jiraEmail && isPendingAccessEmail(jiraEmail)) jiraEmail = "";
  } catch {
    jiraEmail = "";
  }
  if (jiraEmail && provided && jiraEmail !== provided) {
    throw Object.assign(new Error(`Jira email for this account is ${jiraEmail}, not ${provided}.`), {
      status: 400,
    });
  }
  const linkedEmail = linked?.email.trim().toLowerCase() ?? "";
  let email =
    jiraEmail ||
    provided ||
    (linkedEmail && !isPendingAccessEmail(linkedEmail) ? linkedEmail : "") ||
    "";
  if (requireRealEmail && (!email || isPendingAccessEmail(email))) {
    throw Object.assign(
      new Error(
        provided
          ? "Enter a real email for this person."
          : "Jira did not return an email for this person. Enter their email in the add dialog.",
      ),
      { status: 400 },
    );
  }
  if (!email) email = pendingAccessEmail(accountId, name);
  await upsertJiraAccount(email, accountId);
  const previousEmail = linkedEmail;
  if (previousEmail && previousEmail !== email) {
    await prisma.jiraAccount.deleteMany({ where: { email: previousEmail } });
  }
  return { email, previousEmail };
};

/**
 * Add this person to Access, mirroring PersonHome onto User.squadId (never invent a sit squad).
 * An existing row keeps its role and sign-in flag.
 * @param squadId - Squad used only to look the person up in Jira.
 * @param accountId - Jira account id.
 * @param name - Roster name.
 * @param title - Title to store when the Access row has none.
 * @returns Whether a new row was created, and whether Sprint Planner access is on.
 */
export const placeAccessProfile = async (
  squadId: string,
  accountId: string,
  name: string,
  title: PersonTitle | null,
): Promise<{ created: boolean; plannerAccess: boolean }> => {
  const safeSquad = squadId.trim();
  const account = accountId.trim();
  if (!safeSquad || !account) {
    throw Object.assign(new Error("Choose a squad and a person."), { status: 400 });
  }
  const { email, previousEmail } = await prepareAccessEmail(safeSquad, account, name);
  const home = await homeSquadForAccount(account);
  const existing = await prisma.user.findUnique({
    where: { email },
    select: { title: true, plannerAccess: true },
  });
  const keepTitle = existing?.title ? undefined : title;
  if (existing) {
    await prisma.user.update({
      where: { email },
      data: {
        squadId: home.squadId,
        noHome: home.noHome,
        jiraAccountId: account,
        ...(keepTitle ? { title: keepTitle } : {}),
      },
    });
    invalidateAccessRegistryCache();
    return { created: false, plannerAccess: existing.plannerAccess !== false };
  }
  if (previousEmail && previousEmail !== email) {
    const pendingUser = await prisma.user.findUnique({
      where: { email: previousEmail },
      select: { title: true, plannerAccess: true },
    });
    if (pendingUser) {
      await prisma.user.update({
        where: { email: previousEmail },
        data: {
          email,
          squadId: home.squadId,
          noHome: home.noHome,
          jiraAccountId: account,
          ...(pendingUser.title ? {} : title ? { title } : {}),
        },
      });
      invalidateAccessRegistryCache();
      return { created: false, plannerAccess: pendingUser.plannerAccess !== false };
    }
  }
  await prisma.user.create({
    data: {
      email,
      role: "reviewer",
      squadId: home.squadId,
      noHome: home.noHome,
      jiraAccountId: account,
      title,
      plannerAccess: false,
    },
  });
  invalidateAccessRegistryCache();
  return { created: true, plannerAccess: false };
};

/**
 * Add a borrowed person to Access with no squad and no title, using their Jira email.
 * An existing Access row keeps its squad and title. Sprint Planner access stays off for a new row.
 * @param squadId - Borrowing squad, used only to look the person up in Jira.
 * @param accountId - Jira account id.
 * @param name - Roster name, used only when a previous stand-in email must be replaced.
 */
export const ensureBorrowedAccessProfile = async (
  squadId: string,
  accountId: string,
  name: string,
  providedEmail: string | null = null,
): Promise<void> => {
  const safeSquad = squadId.trim();
  const account = accountId.trim();
  if (!safeSquad || !account) {
    throw Object.assign(new Error("Missing squad or Jira account."), { status: 400 });
  }
  const { email, previousEmail } = await prepareAccessEmail(safeSquad, account, name, true, providedEmail);
  const home = await homeSquadForAccount(account);
  const existing = await prisma.user.findUnique({
    where: { email },
    select: { role: true },
  });
  if (existing) {
    await mirrorAccessUserHome(account, email);
    invalidateAccessRegistryCache();
    return;
  }
  if (previousEmail && previousEmail !== email) {
    const pendingUser = await prisma.user.findUnique({
      where: { email: previousEmail },
      select: { role: true },
    });
    if (pendingUser) {
      if (pendingUser.role === "super_admin") return;
      await prisma.user.update({
        where: { email: previousEmail },
        data: { email, squadId: home.squadId, noHome: home.noHome, jiraAccountId: account },
      });
      invalidateAccessRegistryCache();
      return;
    }
  }
  await prisma.user.create({
    data: {
      email,
      role: "reviewer",
      squadId: home.squadId,
      noHome: home.noHome,
      jiraAccountId: account,
      title: null,
      plannerAccess: false,
    },
  });
  invalidateAccessRegistryCache();
};

/**
 * Add a newly created squad person to Access as a reviewer who cannot sign in yet.
 * An existing Access user keeps their role and sign-in flag.
 * @param squadId - Squad the person was added to.
 * @param accountId - Jira account id.
 * @param title - People title chosen at add time.
 */
export const grantReviewerAccess = async (
  squadId: string,
  accountId: string,
  title: PersonTitle | null,
  providedEmail: string | null = null,
): Promise<void> => {
  const safeSquad = squadId.trim();
  const account = accountId.trim();
  if (!safeSquad || !account) {
    throw Object.assign(new Error("Missing squad or Jira account."), { status: 400 });
  }

  const { email } = await prepareAccessEmail(safeSquad, account, account, true, providedEmail);
  const home = await homeSquadForAccount(account);
  // New home members usually have PersonHome already; fall back to the add squad.
  const sitSquad = home.hasHomeRow ? home.squadId : safeSquad;

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { title: true },
  });
  if (existing) {
    await prisma.user.update({
      where: { email },
      data: {
        squadId: home.hasHomeRow ? home.squadId : sitSquad,
        noHome: home.noHome,
        jiraAccountId: account,
        ...(!existing.title && title ? { title } : {}),
      },
    });
    invalidateAccessRegistryCache();
    return;
  }

  await prisma.user.create({
    data: {
      email,
      role: "reviewer",
      squadId: sitSquad,
      noHome: home.noHome,
      jiraAccountId: account,
      title,
      plannerAccess: false,
    },
  });
  invalidateAccessRegistryCache();
};

/**
 * Put this person in Access under the chosen title. Sprint Planner access stays off for a new row.
 * Uses a stand-in email when Jira does not share one, so the title can still be saved.
 * @param squadId - Squad whose Jira site can look the account up. A new row is not assigned to it.
 * @param accountId - Jira account id.
 * @param title - Title chosen for a person who is not tracked yet.
 * @param name - Roster name, used only when a stand-in email is required.
 */
export const assignAccessTitle = async (
  squadId: string,
  accountId: string,
  title: PersonTitle,
  name: string,
): Promise<void> => {
  const safeSquad = squadId.trim();
  const account = accountId.trim();
  if (!safeSquad || !account) {
    throw Object.assign(new Error("Missing squad or Jira account."), { status: 400 });
  }

  const { email, previousEmail } = await prepareAccessEmail(safeSquad, account, name);

  const existing = await prisma.user.findUnique({ where: { email }, select: { email: true } });
  if (existing) {
    await prisma.user.update({ where: { email }, data: { title, jiraAccountId: account } });
  } else if (previousEmail && previousEmail !== email) {
    const pendingUser = await prisma.user.findUnique({ where: { email: previousEmail }, select: { email: true } });
    if (pendingUser) {
      await prisma.user.update({
        where: { email: previousEmail },
        data: { email, title, jiraAccountId: account },
      });
    } else {
      await prisma.user.create({
        data: {
          email,
          role: "reviewer",
          squadId: null,
          jiraAccountId: account,
          title,
          plannerAccess: false,
        },
      });
    }
  } else {
    await prisma.user.create({
      data: {
        email,
        role: "reviewer",
        squadId: null,
        jiraAccountId: account,
        title,
        plannerAccess: false,
      },
    });
  }
  invalidateAccessRegistryCache();
};
