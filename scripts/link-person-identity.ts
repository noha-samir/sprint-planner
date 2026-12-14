/**
 * Report (and optionally apply) person-identity links across User, Resource, PersonHome.
 *
 * Usage (report only):
 *   npx dotenv -e .env.local -e .env -- npx tsx scripts/link-person-identity.ts
 *
 * Usage (apply safe links after review):
 *   npx dotenv -e .env.local -e .env -- npx tsx scripts/link-person-identity.ts --apply
 */
import { createPrismaClient } from "../src/lib/db/createPrismaClient";

const prisma = createPrismaClient();
const apply = process.argv.includes("--apply");

type Row = {
  kind: string;
  detail: string;
};

const main = async () => {
  const report: Row[] = [];

  const [users, resources, homes, maps, jiraAccounts] = await Promise.all([
    prisma.user.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        email: true,
        jiraAccountId: true,
        jiraDisplayName: true,
        squadId: true,
      },
    }),
    prisma.resource.findMany({
      select: {
        id: true,
        squadId: true,
        name: true,
        jiraAccountId: true,
        userId: true,
      },
    }),
    prisma.personHome.findMany({
      select: { jiraAccountId: true, squadId: true, resourceName: true },
    }),
    prisma.jiraAssigneeMap.findMany({
      select: { squadId: true, resourceName: true, jiraAccountId: true },
    }),
    prisma.jiraAccount.findMany({ select: { email: true, accountId: true } }),
  ]);

  const accountByEmail = new Map(
    jiraAccounts.map((row) => [row.email.trim().toLowerCase(), row.accountId] as const),
  );
  const userByAccount = new Map(
    users.filter((u) => u.jiraAccountId).map((u) => [u.jiraAccountId as string, u] as const),
  );
  const mapAccount = new Map(
    maps.map(
      (row) =>
        [`${row.squadId}::${row.resourceName.trim().toLowerCase()}`, row.jiraAccountId] as [
          string,
          typeof row.jiraAccountId,
        ],
    ),
  );

  // Users missing jiraAccountId but linked via JiraAccount email.
  for (const user of users) {
    if (user.jiraAccountId) continue;
    const accountId = accountByEmail.get(user.email.trim().toLowerCase());
    if (accountId) {
      report.push({
        kind: "user_missing_account",
        detail: `${user.email} → can set jiraAccountId=${accountId}`,
      });
      if (apply) {
        const clash = await prisma.user.findFirst({
          where: { jiraAccountId: accountId, NOT: { id: user.id } },
          select: { email: true },
        });
        if (!clash) {
          await prisma.user.update({
            where: { id: user.id },
            data: { jiraAccountId: accountId },
          });
          userByAccount.set(accountId, { ...user, jiraAccountId: accountId });
        } else {
          report.push({
            kind: "user_account_clash",
            detail: `${user.email} wants ${accountId} but ${clash.email} already has it`,
          });
        }
      }
    } else {
      report.push({
        kind: "user_no_jira",
        detail: `${user.email} has no JiraAccount and no jiraAccountId`,
      });
    }
  }

  // Resources missing jiraAccountId.
  for (const resource of resources) {
    if (resource.jiraAccountId) {
      if (!resource.userId) {
        const user = userByAccount.get(resource.jiraAccountId);
        if (user) {
          report.push({
            kind: "resource_missing_userId",
            detail: `${resource.squadId}/${resource.name} account=${resource.jiraAccountId} → user ${user.email}`,
          });
          if (apply) {
            await prisma.resource.update({
              where: { id: resource.id },
              data: { userId: user.id },
            });
          }
        } else {
          report.push({
            kind: "resource_orphan_account",
            detail: `${resource.squadId}/${resource.name} has account=${resource.jiraAccountId} but no User`,
          });
        }
      }
      continue;
    }

    const key = `${resource.squadId}::${resource.name.trim().toLowerCase()}`;
    const fromMap = mapAccount.get(key);
    const fromHome = homes.find(
      (h) =>
        h.squadId === resource.squadId &&
        h.resourceName.trim().toLowerCase() === resource.name.trim().toLowerCase(),
    )?.jiraAccountId;
    const accountId = fromMap || fromHome || null;
    if (accountId) {
      const user = userByAccount.get(accountId);
      report.push({
        kind: "resource_missing_account",
        detail: `${resource.squadId}/${resource.name} → jiraAccountId=${accountId}${user ? ` user=${user.email}` : " (no User)"}`,
      });
      if (apply) {
        await prisma.resource.update({
          where: { id: resource.id },
          data: { jiraAccountId: accountId, userId: user?.id ?? null },
        });
      }
    } else {
      report.push({
        kind: "resource_unlinked",
        detail: `${resource.squadId}/${resource.name} has no map/home account (needs manual link)`,
      });
    }
  }

  // Users with home squad but no capacity row for that account on home.
  for (const user of users) {
    const accountId = user.jiraAccountId || accountByEmail.get(user.email.trim().toLowerCase());
    if (!accountId || !user.squadId) continue;
    const onHome = resources.some(
      (r) => r.squadId === user.squadId && (r.jiraAccountId === accountId || r.userId === user.id),
    );
    if (!onHome) {
      report.push({
        kind: "user_missing_home_capacity",
        detail: `${user.email} home=${user.squadId} has no Resource membership (create from Access edit or borrow flow)`,
      });
    }
  }

  const byKind = new Map<string, number>();
  for (const row of report) {
    byKind.set(row.kind, (byKind.get(row.kind) ?? 0) + 1);
  }

  console.log(apply ? "Applied safe links. Remaining / noted:" : "Report only (pass --apply to write):");
  console.log("Counts:", Object.fromEntries(byKind));
  for (const row of report) {
    console.log(`[${row.kind}] ${row.detail}`);
  }
};

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
