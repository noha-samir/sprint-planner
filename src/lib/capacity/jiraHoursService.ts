/**
 * Capacity page Jira hours for one squad: its own open-sprint hours, plus the hours its home people have on
 * the squads that borrow them (lent hours, counted on the home squad).
 */
import "server-only";

import { prisma } from "@/lib/db/prisma";
import { getTracker, readSquadJiraConfig } from "@/lib/tracker";
import type { JiraApiCredentials } from "@/lib/tracker/shared";
import { readSquadJiraHours, saveSquadJiraHours, type SquadJiraHours } from "./jiraHoursStore";

/** A newer read than this is reused instead of calling Jira again. */
export const JIRA_HOURS_REUSE_MS = 60_000;

/** Hours the squad's home people have on another squad (only their accounts are kept). */
export type LentJiraHours = {
  squadId: string;
  squadName: string;
  hoursByAccount: Record<string, number>;
  fetchedAt: string | null;
};

export type CapacityJiraHours = {
  /** The squad's own read; null before the first one. */
  hours: SquadJiraHours | null;
  lent: LentJiraHours[];
  /** Squads that could not be read on the last refresh, with the reason. */
  warnings: string[];
};

/** Home accounts of the squad and the other squads that borrow any of them. */
const lendingPlan = async (squadId: string) => {
  const homes = await prisma.personHome.findMany({ where: { squadId }, select: { jiraAccountId: true } });
  const homeAccounts = homes.map((row) => row.jiraAccountId);
  const borrows =
    homeAccounts.length === 0
      ? []
      : await prisma.personBorrow.findMany({
          where: { homeAccountId: { in: homeAccounts }, borrowingSquadId: { not: squadId } },
          select: { borrowingSquadId: true },
        });
  const lentSquadIds = [...new Set(borrows.map((row) => row.borrowingSquadId))].sort();
  const squads =
    lentSquadIds.length === 0
      ? []
      : await prisma.squad.findMany({ where: { id: { in: lentSquadIds } }, select: { id: true, name: true } });
  const names = new Map(squads.map((squad) => [squad.id, squad.name]));
  return { homeAccounts: new Set(homeAccounts), lentSquadIds, names };
};

/**
 * The squad's current Jira sprint: the active sprint most of its board's stories are in (as the dashboard shows it),
 * so a second open sprint is not counted. Null when the board has no story in an active sprint.
 */
export const currentJiraSprintId = async (squadId: string): Promise<number | null> => {
  const groups = await prisma.task.groupBy({
    by: ["jiraSprintId"],
    where: { squadId, jiraSprintState: "active", jiraSprintId: { not: null } },
    _count: { _all: true },
  });
  const ranked = groups
    .filter((group): group is typeof group & { jiraSprintId: number } => typeof group.jiraSprintId === "number")
    .sort((left, right) => right._count._all - left._count._all || left.jiraSprintId - right.jiraSprintId);
  return ranked[0]?.jiraSprintId ?? null;
};

const assemble = async (
  squadId: string,
  plan: Awaited<ReturnType<typeof lendingPlan>>,
  warnings: string[],
): Promise<CapacityJiraHours> => {
  const reads = await readSquadJiraHours([squadId, ...plan.lentSquadIds]);
  const byId = new Map(reads.map((read) => [read.squadId, read]));
  const lent = plan.lentSquadIds.map((id) => {
    const read = byId.get(id);
    const hoursByAccount = Object.fromEntries(
      Object.entries(read?.hoursByAccount ?? {}).filter(([accountId]) => plan.homeAccounts.has(accountId)),
    );
    return { squadId: id, squadName: plan.names.get(id) ?? id, hoursByAccount, fetchedAt: read?.fetchedAt ?? null };
  });
  return { hours: byId.get(squadId) ?? null, lent, warnings };
};

/** The saved reads for the squad and the squads its people are lent to (no Jira call). */
export const loadCapacityJiraHours = async (squadId: string): Promise<CapacityJiraHours> =>
  assemble(squadId, await lendingPlan(squadId), []);

/**
 * Read Jira again for the squad and every squad its people are lent to (one search each), save, and return.
 * A squad read in the last minute is not read again. A lent squad that cannot be read becomes a warning;
 * the open squad's own failure is thrown.
 * @param credentials - The caller's own Jira sign-in.
 */
export const refreshCapacityJiraHours = async (
  squadId: string,
  credentials: JiraApiCredentials,
  now = Date.now(),
): Promise<CapacityJiraHours> => {
  const plan = await lendingPlan(squadId);
  const saved = new Map((await readSquadJiraHours([squadId, ...plan.lentSquadIds])).map((read) => [read.squadId, read]));
  const warnings: string[] = [];
  const readSquad = async (id: string) => {
    const previous = saved.get(id);
    if (previous && now - Date.parse(previous.fetchedAt) < JIRA_HOURS_REUSE_MS) return;
    const config = await readSquadJiraConfig(id);
    const read = await getTracker().capacity.openSprintHours(credentials, config, await currentJiraSprintId(id));
    await saveSquadJiraHours({ squadId: id, ...read });
  };
  await readSquad(squadId);
  for (const id of plan.lentSquadIds) {
    try {
      await readSquad(id);
    } catch (error) {
      const reason = error instanceof Error && "status" in error && Number((error as { status: unknown }).status) < 500
        ? error.message
        : "Jira could not be read";
      warnings.push(`${plan.names.get(id) ?? id}: ${reason}`);
    }
  }
  return assemble(squadId, plan, warnings);
};
