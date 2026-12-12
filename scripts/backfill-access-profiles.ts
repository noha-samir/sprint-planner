/**
 * Create Access User rows for PersonHome roster people and squad EM/PM emails that are missing.
 *
 * Usage:
 *   npx dotenv -e .env.local -e .env -- npx tsx scripts/backfill-access-profiles.ts
 */
import { PrismaClient, type UserRole } from "@prisma/client";

const prisma = new PrismaClient();
const PENDING_DOMAIN = "sprint-planner.local";

const pendingEmail = (accountId: string, name: string) => {
  const slug =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ".")
      .replace(/^\.|\.$/g, "")
      .slice(0, 40) || "person";
  const suffix = accountId.trim().toLowerCase().replace(/[^a-z0-9]+/g, "").slice(-10) || "account";
  return `${slug}.${suffix}@${PENDING_DOMAIN}`;
};

const titleFromType = (type: string | null | undefined) => {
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

const roleForTitle = (title: string | null): UserRole => {
  if (title === "Engineering Manager" || title === "Senior Engineering Manager") return "em";
  if (title === "Product Manager") return "reviewer";
  return "editor";
};

async function ensureLeads() {
  const squads = await prisma.squad.findMany({
    select: { id: true, emEmail: true, pmEmails: true },
  });
  let created = 0;
  const seen = new Set<string>();
  for (const squad of squads) {
    const leads: Array<{ email: string; kind: "em" | "pm" }> = [];
    const em = squad.emEmail.trim().toLowerCase();
    if (em.includes("@")) leads.push({ email: em, kind: "em" });
    for (const raw of squad.pmEmails ?? []) {
      const pm = raw.trim().toLowerCase();
      if (pm.includes("@")) leads.push({ email: pm, kind: "pm" });
    }
    for (const lead of leads) {
      if (seen.has(lead.email)) continue;
      seen.add(lead.email);
      const existing = await prisma.user.findUnique({ where: { email: lead.email } });
      if (existing) continue;
      const title = lead.kind === "em" ? "Engineering Manager" : "Product Manager";
      await prisma.user.create({
        data: {
          email: lead.email,
          role: lead.kind === "em" ? "em" : "reviewer",
          squadId: squad.id,
          title,
          plannerAccess: false,
          noHome: false,
        },
      });
      created += 1;
      console.log(`LEAD ${lead.email} -> ${squad.id} (${title})`);
    }
  }
  return created;
}

async function ensureRoster() {
  const homes = await prisma.personHome.findMany({
    select: { jiraAccountId: true, squadId: true, resourceName: true },
  });
  const links = await prisma.jiraAccount.findMany({
    where: { accountId: { in: homes.map((h) => h.jiraAccountId) } },
    select: { email: true, accountId: true },
  });
  const emailByAccount = new Map(links.map((row) => [row.accountId, row.email.trim().toLowerCase()]));
  const resources = await prisma.resource.findMany({
    select: { squadId: true, name: true, type: true },
  });
  const typeByKey = new Map(
    resources.map((row) => [`${row.squadId}::${row.name.trim().toLowerCase()}`, row.type]),
  );

  let created = 0;
  for (const home of homes) {
    const accountId = home.jiraAccountId.trim();
    if (!accountId) continue;
    let email = emailByAccount.get(accountId) ?? "";
    if (!email) {
      email = pendingEmail(accountId, home.resourceName);
      await prisma.jiraAccount.upsert({
        where: { email },
        create: { email, accountId },
        update: { accountId },
      });
      emailByAccount.set(accountId, email);
    }
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) continue;
    const type = home.squadId
      ? typeByKey.get(`${home.squadId}::${home.resourceName.trim().toLowerCase()}`)
      : null;
    const title = titleFromType(type);
    await prisma.user.create({
      data: {
        email,
        role: roleForTitle(title),
        squadId: home.squadId,
        title,
        jiraDisplayName: home.resourceName.trim() || null,
        plannerAccess: false,
        noHome: home.squadId == null,
      },
    });
    created += 1;
    console.log(`ROSTER ${home.resourceName} <${email}> -> ${home.squadId ?? "(null)"} (${title ?? "no title"})`);
  }
  return created;
}

async function main() {
  const leads = await ensureLeads();
  const roster = await ensureRoster();
  console.log(`Done. leadsCreated=${leads} rosterCreated=${roster}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
