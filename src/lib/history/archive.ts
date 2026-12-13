import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { PublicError } from "@/lib/http/publicError";
import { isSameArchive } from "@/lib/history/sameSnapshot";
import type { SprintHistoryEntry, SprintHistoryListItem } from "@/lib/history/types";
import type { Config, Resource, Task } from "@/lib/scheduler/types";

/** The database client or an open transaction. */
export type HistoryDb = Prisma.TransactionClient | typeof prisma;

/** A board to archive: its stories, people and sprint config. */
export type SprintArchiveInput = { tasks: Task[]; resources: Resource[]; config: Config };

const asJson = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;

type HistoryRow = {
  id: string;
  squadId: string;
  archivedAt: Date;
  sprintStartDate: string;
  planningSunday: string;
  totalTasks: number;
  carryOverTasks: number;
  totalResources: number;
};

/** One archive row as a list item (no snapshots). */
export const toHistoryListItem = (row: HistoryRow): SprintHistoryListItem => ({
  id: row.id,
  archivedAt: row.archivedAt.toISOString(),
  squadId: row.squadId,
  sprintStartDate: row.sprintStartDate,
  planningSunday: row.planningSunday,
  summary: {
    totalTasks: row.totalTasks,
    carryOverTasks: row.carryOverTasks,
    totalResources: row.totalResources,
  },
});

/** One archive row with its stories, people and config. */
export const toHistoryEntry = (
  row: HistoryRow & { tasksSnapshot: unknown; resourcesSnapshot: unknown; configSnapshot: unknown },
): SprintHistoryEntry => ({
  ...toHistoryListItem(row),
  tasks: Array.isArray(row.tasksSnapshot) ? (row.tasksSnapshot as Task[]) : [],
  resources: Array.isArray(row.resourcesSnapshot) ? (row.resourcesSnapshot as Resource[]) : [],
  config: row.configSnapshot as Config,
});

/**
 * Save one archive. When the squad's latest archive for this sprint already holds exactly this
 * board (a retried Start New Sprint, or a second Restore), that archive is returned instead of a
 * duplicate. Runs in `db`, so it can share a transaction with the board save. History is never pruned.
 * @throws PublicError (400) when the squad does not exist.
 */
export const writeSprintArchive = async (
  db: HistoryDb,
  squadId: string,
  { tasks, resources, config }: SprintArchiveInput,
): Promise<{ item: SprintHistoryEntry; alreadyArchived: boolean }> => {
  const squadExists = await db.squad.findUnique({ where: { id: squadId }, select: { id: true } });
  if (!squadExists) throw new PublicError(`Unknown squad "${squadId}".`, 400);

  const latest = await db.sprintHistory.findFirst({
    where: { squadId, sprintStartDate: config.sprintStartDate },
    orderBy: { archivedAt: "desc" },
  });
  if (
    latest &&
    isSameArchive(
      {
        sprintStartDate: latest.sprintStartDate,
        tasks: latest.tasksSnapshot,
        resources: latest.resourcesSnapshot,
        config: latest.configSnapshot,
      },
      { sprintStartDate: config.sprintStartDate, tasks, resources, config },
    )
  ) {
    return { item: toHistoryEntry(latest), alreadyArchived: true };
  }

  const item: SprintHistoryEntry = {
    id: crypto.randomUUID(),
    archivedAt: new Date().toISOString(),
    squadId,
    sprintStartDate: config.sprintStartDate,
    planningSunday: config.planningSunday,
    tasks,
    resources,
    config,
    summary: {
      totalTasks: tasks.length,
      carryOverTasks: tasks.filter((task) => !!task.carryToNextSprint).length,
      totalResources: resources.length,
    },
  };
  await db.sprintHistory.create({
    data: {
      id: item.id,
      squadId,
      archivedAt: new Date(item.archivedAt),
      sprintStartDate: item.sprintStartDate,
      planningSunday: item.planningSunday,
      tasksSnapshot: asJson(tasks),
      resourcesSnapshot: asJson(resources),
      configSnapshot: asJson(config),
      totalTasks: item.summary.totalTasks,
      carryOverTasks: item.summary.carryOverTasks,
      totalResources: item.summary.totalResources,
    },
  });
  return { item, alreadyArchived: false };
};
