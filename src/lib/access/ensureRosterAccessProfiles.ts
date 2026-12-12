import { prisma } from "@/lib/db/prisma";
import { upsertJiraAccount } from "@/lib/authz/jiraAccountsStore";
import { pendingAccessEmail } from "./pendingAccessEmail";
import { personTitleOrNull, type PersonTitle } from "./personTitle";
import type { ResourceType } from "@/lib/scheduler/types";

const titleFromResourceType = (type: string | null | undefined): PersonTitle | null => {
  switch (type) {
    case "BE":
      return "Backend";
    case "FE":
      return "Frontend";
    case "MO":
      return "Mobile";
    case "QC":
      return "Quality Control";
    case "PM":
      return "Product Manager";
    default:
      return null;
  }
};

const roleForTitle = (title: PersonTitle | null): "em" | "editor" | "reviewer" => {
  if (title === "Engineering Manager" || title === "Senior Engineering Manager") return "em";
  if (title === "Product Manager") return "reviewer";
  return "editor";
};

/**
 * Ensure every PersonHome roster person has an Access User row (and JiraAccount link).
 * Creates a stand-in email when no Jira email is linked yet.
 * @returns How many Access users were created.
 */
export const ensureRosterAccessProfiles = async (): Promise<{ created: number }> => {
  const homes = await prisma.personHome.findMany({
    select: { jiraAccountId: true, squadId: true, resourceName: true },
  });
  if (homes.length === 0) return { created: 0 };

  const accountIds = homes.map((row) => row.jiraAccountId);
  const links = await prisma.jiraAccount.findMany({
    where: { accountId: { in: accountIds } },
    select: { email: true, accountId: true },
  });
  const emailByAccount = new Map(links.map((row) => [row.accountId, row.email.trim().toLowerCase()]));

  const homeResourceFilters = homes
    .filter((home) => home.squadId)
    .map((home) => ({
      squadId: home.squadId as string,
      name: home.resourceName,
    }));
  const resources =
    homeResourceFilters.length > 0
      ? await prisma.resource.findMany({
          where: { OR: homeResourceFilters },
          select: { squadId: true, name: true, type: true },
        })
      : [];
  const typeBySquadName = new Map(
    resources.map((row) => [`${row.squadId}::${row.name.trim().toLowerCase()}`, row.type as ResourceType]),
  );

  let created = 0;
  for (const home of homes) {
    const accountId = home.jiraAccountId.trim();
    if (!accountId) continue;

    let email = emailByAccount.get(accountId) ?? "";
    if (!email) {
      email = pendingAccessEmail(accountId, home.resourceName);
      await upsertJiraAccount(email, accountId);
      emailByAccount.set(accountId, email);
    }

    const existing = await prisma.user.findUnique({
      where: { email },
      select: { email: true },
    });
    if (existing) continue;

    const resourceType = home.squadId
      ? typeBySquadName.get(`${home.squadId}::${home.resourceName.trim().toLowerCase()}`)
      : undefined;
    const title = personTitleOrNull(titleFromResourceType(resourceType));
    await prisma.user.create({
      data: {
        email,
        role: roleForTitle(title),
        squadId: home.squadId,
        jiraAccountId: accountId,
        title,
        jiraDisplayName: home.resourceName.trim() || null,
        plannerAccess: false,
        noHome: home.squadId == null,
      },
    });
    created += 1;
  }

  return { created };
};
