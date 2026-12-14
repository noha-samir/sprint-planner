/**
 * One-time realign: PersonHome wins. Rewrite Access User.squadId / noHome to match.
 * Squad EM / PM leads without PersonHome keep (or get) their lead sit squad.
 *
 * Usage:
 *   dotenv -e .env.local -e .env -- npx tsx scripts/realign-person-homes.ts
 */
import { createPrismaClient } from "../src/lib/db/createPrismaClient";

const prisma = createPrismaClient();

async function main() {
  const [homes, links, users, squads] = await Promise.all([
    prisma.personHome.findMany({
      select: { jiraAccountId: true, squadId: true, resourceName: true },
    }),
    prisma.jiraAccount.findMany({
      select: { email: true, accountId: true },
    }),
    prisma.user.findMany({
      select: { email: true, squadId: true, noHome: true },
    }),
    prisma.squad.findMany({
      select: { id: true, emEmail: true, pmEmails: true },
    }),
  ]);

  const homeByAccount = new Map(homes.map((row) => [row.jiraAccountId, row]));
  const accountByEmail = new Map(
    links.map((row) => [row.email.trim().toLowerCase(), row.accountId]),
  );
  const leadSquadByEmail = new Map<string, string>();
  for (const squad of squads) {
    const em = squad.emEmail.trim().toLowerCase();
    if (em.includes("@") && !leadSquadByEmail.has(em)) leadSquadByEmail.set(em, squad.id);
    for (const raw of squad.pmEmails ?? []) {
      const pm = raw.trim().toLowerCase();
      if (pm.includes("@") && !leadSquadByEmail.has(pm)) leadSquadByEmail.set(pm, squad.id);
    }
  }

  const fixes: Array<{
    email: string;
    oldSquadId: string | null;
    newSquadId: string | null;
    noHome: boolean;
    reason: string;
  }> = [];

  for (const user of users) {
    const email = user.email.trim().toLowerCase();
    const accountId = accountByEmail.get(email);
    const leadSquad = leadSquadByEmail.get(email) ?? null;

    if (!accountId) {
      if (user.squadId == null && leadSquad) {
        fixes.push({
          email,
          oldSquadId: user.squadId,
          newSquadId: leadSquad,
          noHome: false,
          reason: "squad-lead-no-jira-assign",
        });
      }
      continue;
    }

    const home = homeByAccount.get(accountId);
    if (!home) {
      const newSquadId = user.squadId ?? leadSquad;
      const noHome = false;
      if (user.squadId !== newSquadId || Boolean(user.noHome) !== noHome) {
        fixes.push({
          email,
          oldSquadId: user.squadId,
          newSquadId,
          noHome,
          reason: leadSquad && !user.squadId ? "squad-lead-preserve" : "no-person-home-keep-or-lead",
        });
      }
      continue;
    }

    const newSquadId = home.squadId;
    const noHome = home.squadId == null;
    if (user.squadId !== newSquadId || Boolean(user.noHome) !== noHome) {
      fixes.push({
        email,
        oldSquadId: user.squadId,
        newSquadId,
        noHome,
        reason: "mirror-person-home",
      });
    }
  }

  for (const fix of fixes) {
    await prisma.user.update({
      where: { email: fix.email },
      data: { squadId: fix.newSquadId, noHome: fix.noHome },
    });
    console.log(
      `${fix.email}: ${fix.oldSquadId ?? "(null)"} -> ${fix.newSquadId ?? "(null)"} noHome=${fix.noHome} (${fix.reason})`,
    );
  }

  console.log(`Realigned ${fixes.length} Access user(s).`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
