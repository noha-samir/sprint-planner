/**
 * Cheap read of a squad's board version (for 304 answers) without loading the board.
 */
import { prisma } from "@/lib/db/prisma";
import { sanitizeSquadKey } from "../permissions";

/**
 * The board version without reading the board: the later of SprintConfig and PlannerMeta `updatedAt`
 * (the same value `readSquadPlannerState` returns as `updatedAt`). Used for cheap 304 answers.
 * @param squadId - Squad id.
 * @returns ISO time, or null when the squad has no board yet.
 */
export const readSquadBoardVersion = async (squadId: string): Promise<string | null> => {
  const safe = sanitizeSquadKey(squadId);
  if (!safe) return null;
  const [config, meta] = await Promise.all([
    prisma.sprintConfig.findUnique({ where: { squadId: safe }, select: { updatedAt: true } }),
    prisma.plannerMeta.findUnique({ where: { squadId: safe }, select: { updatedAt: true } }),
  ]);
  const times = [config?.updatedAt, meta?.updatedAt].filter(Boolean) as Date[];
  return times.length > 0 ? new Date(Math.max(...times.map((d) => d.getTime()))).toISOString() : null;
};
