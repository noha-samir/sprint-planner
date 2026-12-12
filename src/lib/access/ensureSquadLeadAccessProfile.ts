import { prisma } from "@/lib/db/prisma";
import type { Squad } from "./registry";

type LeadKind = "em" | "pm";

type SquadLead = {
  email: string;
  squadId: string;
  kind: LeadKind;
};

const collectLeads = (squads: Array<Pick<Squad, "id" | "emEmail" | "pmEmails">>): SquadLead[] => {
  const leads: SquadLead[] = [];
  for (const squad of squads) {
    const em = squad.emEmail.trim().toLowerCase();
    if (em.includes("@")) {
      leads.push({ email: em, squadId: squad.id, kind: "em" });
    }
    for (const raw of squad.pmEmails ?? []) {
      const pm = raw.trim().toLowerCase();
      if (pm.includes("@")) {
        leads.push({ email: pm, squadId: squad.id, kind: "pm" });
      }
    }
  }
  return leads;
};

/**
 * Ensure each squad EM / PM has an Access User profile.
 * Assigns home (User.squadId + PersonHome when a Jira link exists) only when they have no home yet.
 * Does not move someone who already has a different home.
 * @param squads - Squad rows with emEmail / pmEmails.
 * @returns How many users were created or home-assigned.
 */
export const ensureSquadLeadAccessProfiles = async (
  squads: Array<Pick<Squad, "id" | "emEmail" | "pmEmails">>,
): Promise<{ created: number; homeAssigned: number }> => {
  const leads = collectLeads(squads);
  if (leads.length === 0) return { created: 0, homeAssigned: 0 };

  let created = 0;
  let homeAssigned = 0;

  // One pass per unique email — first lead squad wins for missing home.
  const seen = new Set<string>();
  for (const lead of leads) {
    if (seen.has(lead.email)) continue;
    seen.add(lead.email);

    const title = lead.kind === "em" ? "Engineering Manager" : "Product Manager";
    const role = lead.kind === "em" ? ("em" as const) : ("reviewer" as const);

    const existing = await prisma.user.findUnique({
      where: { email: lead.email },
      select: { email: true, squadId: true, title: true, role: true, noHome: true },
    });

    const jira = await prisma.jiraAccount.findUnique({
      where: { email: lead.email },
      select: { accountId: true },
    });
    const accountId = jira?.accountId?.trim() ?? "";

    if (!existing) {
      await prisma.user.create({
        data: {
          email: lead.email,
          role,
          squadId: lead.squadId,
          jiraAccountId: accountId || null,
          title,
          plannerAccess: false,
          noHome: false,
        },
      });
      created += 1;
      homeAssigned += 1;
    } else if (!existing.squadId && !existing.noHome) {
      await prisma.user.update({
        where: { email: lead.email },
        data: {
          squadId: lead.squadId,
          noHome: false,
          ...(accountId ? { jiraAccountId: accountId } : {}),
          ...(existing.title ? {} : { title }),
          ...(existing.role === "super_admin" || existing.role === "em" || lead.kind !== "em"
            ? {}
            : { role: "em" as const }),
        },
      });
      homeAssigned += 1;
    } else if (!existing.title || accountId) {
      await prisma.user.update({
        where: { email: lead.email },
        data: {
          ...(!existing.title ? { title } : {}),
          ...(accountId ? { jiraAccountId: accountId } : {}),
        },
      });
    }

    if (!accountId) continue;

    const home = await prisma.personHome.findUnique({
      where: { jiraAccountId: accountId },
      select: { squadId: true, resourceName: true },
    });
    const displayName =
      home?.resourceName?.trim() ||
      existing?.email?.split("@")[0] ||
      lead.email.split("@")[0] ||
      lead.email;

    if (!home) {
      await prisma.personHome.create({
        data: {
          jiraAccountId: accountId,
          squadId: lead.squadId,
          resourceName: displayName,
        },
      });
    } else if (!home.squadId) {
      await prisma.personHome.update({
        where: { jiraAccountId: accountId },
        data: { squadId: lead.squadId },
      });
    }
  }

  return { created, homeAssigned };
};
