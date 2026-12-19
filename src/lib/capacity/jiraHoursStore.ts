/** Cache of each squad's open-sprint Jira hours for the Capacity page (one `CapacityJiraHours` row per squad). */
import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { JiraStoryKeys } from "@/lib/tracker/shared";

/** A squad's Jira hours as last read. */
export type SquadJiraHours = {
  squadId: string;
  /** Estimate hours per Jira account id. */
  hoursByAccount: Record<string, number>;
  unassignedHours: number;
  subtaskCount: number;
  truncated: boolean;
  /** Stories whose hours Jira counted; null for reads saved before story keys were kept. */
  storyKeys: JiraStoryKeys | null;
  /** ISO time of the read. */
  fetchedAt: string;
};

const cleanHours = (value: unknown): Record<string, number> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]),
    ),
  );
};

const cleanKeys = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((key): key is string => typeof key === "string" && key.trim() !== "") : [];

const cleanStoryKeys = (value: unknown): JiraStoryKeys | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as { development?: unknown; testing?: unknown };
  return { development: cleanKeys(raw.development), testing: cleanKeys(raw.testing) };
};

/**
 * The cached Jira hours of these squads (squads never read are left out).
 * @param squadIds - Squads to read.
 */
export const readSquadJiraHours = async (squadIds: readonly string[]): Promise<SquadJiraHours[]> => {
  if (squadIds.length === 0) return [];
  const rows = await prisma.capacityJiraHours.findMany({ where: { squadId: { in: [...squadIds] } } });
  return rows.map((row) => ({
    squadId: row.squadId,
    hoursByAccount: cleanHours(row.hoursByAccount),
    unassignedHours: row.unassignedHours,
    subtaskCount: row.subtaskCount,
    truncated: row.truncated,
    storyKeys: cleanStoryKeys(row.storyKeys),
    fetchedAt: row.fetchedAt.toISOString(),
  }));
};

/** Save a squad's freshly read Jira hours. */
export const saveSquadJiraHours = async (hours: Omit<SquadJiraHours, "fetchedAt">, fetchedAt = new Date()): Promise<SquadJiraHours> => {
  const data = {
    hoursByAccount: hours.hoursByAccount,
    unassignedHours: hours.unassignedHours,
    subtaskCount: hours.subtaskCount,
    truncated: hours.truncated,
    storyKeys: hours.storyKeys ?? Prisma.DbNull,
    fetchedAt,
  };
  await prisma.capacityJiraHours.upsert({
    where: { squadId: hours.squadId },
    create: { squadId: hours.squadId, ...data },
    update: data,
  });
  return { ...hours, fetchedAt: fetchedAt.toISOString() };
};
