/** Reads and saves the shared board settings (one `BoardSettings` row, id 1). */
import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { logHandledError } from "@/lib/logging/logger";
import { PublicError } from "@/lib/http/publicError";
import { setStoryStatusCatalog } from "@/lib/scheduler/taskStatus";
import {
  BOARD_SETTINGS_DEFAULTS,
  mobileAppsErrors,
  mobileAppsFromFlags,
  normalizeMobileApps,
  normalizeStoryStatuses,
  removedStoryStatuses,
  storyStatusesErrors,
  storyStatusRenames,
  type BoardSettings,
  type MobileApp,
  type StoryStatusEdit,
} from "./boardSettings";

const SETTINGS_ID = 1;

/**
 * Rename a status inside the stored Jira snapshots ("Needs push" compares the story with this copy), ignoring case,
 * so a renamed status does not show as a change Jira is missing.
 * @returns How many snapshots changed.
 */
const renameSnapshotStatus = (tx: Prisma.TransactionClient, from: string, to: string): Promise<number> =>
  tx.$executeRaw`
    UPDATE "TaskJiraLink"
    SET "syncedFields" = jsonb_set("syncedFields", '{status}', to_jsonb(${to}::text)),
        "updatedAt" = (NOW() AT TIME ZONE 'UTC')
    WHERE jsonb_typeof("syncedFields") = 'object'
      AND lower(btrim("syncedFields"->>'status')) = lower(${from})`;

/** Apps for a board that never saved a list: the app flags its stories already use. */
const appsFromStories = async (): Promise<MobileApp[]> => {
  const rows = await prisma.task.findMany({ select: { mobileApp: true }, distinct: ["mobileApp"] });
  return mobileAppsFromFlags(rows.map((row) => row.mobileApp));
};

/** The shared board settings (defaults for anything not saved yet). */
export const readBoardSettings = async (): Promise<BoardSettings> => {
  const row = await prisma.boardSettings.findUnique({ where: { id: SETTINGS_ID } });
  return {
    mobileApps: row?.mobileApps == null ? await appsFromStories() : normalizeMobileApps(row.mobileApps),
    storyStatuses:
      row?.storyStatuses == null ? BOARD_SETTINGS_DEFAULTS.storyStatuses : normalizeStoryStatuses(row.storyStatuses),
  };
};

/** A change to the board settings; a missing part keeps its saved value. */
export type BoardSettingsChange = {
  mobileApps?: MobileApp[];
  /** Rows carry `previousName` when they rename a saved status. */
  storyStatuses?: StoryStatusEdit[];
};

/**
 * Save the shared board settings (super admin). Throws `PublicError(400)` when a list is not valid, when a saved
 * app is missing (apps are hidden, never removed) or when a removed status is still used by stories.
 * A renamed status is renamed on every story that has it and in the stories' stored Jira snapshots, in the same
 * transaction; those squads' boards get a new version so an open tab reloads instead of saving the old name back.
 * @returns The saved settings and how many stories were renamed.
 */
export const writeBoardSettings = async (
  change: BoardSettingsChange,
): Promise<{ settings: BoardSettings; storiesRenamed: number }> => {
  const saved = await readBoardSettings();
  const mobileApps = change.mobileApps ? normalizeMobileApps(change.mobileApps) : saved.mobileApps;
  const statusEdits = change.storyStatuses ?? null;
  const storyStatuses = statusEdits ? normalizeStoryStatuses(statusEdits) : saved.storyStatuses;

  const errors = [
    ...(change.mobileApps ? mobileAppsErrors(mobileApps, saved.mobileApps.map((app) => app.id)) : []),
    ...(statusEdits ? storyStatusesErrors(storyStatuses) : []),
  ];
  if (errors.length > 0) throw new PublicError(errors.join(" "), 400);

  const savedNames = saved.storyStatuses.map((status) => status.name);
  const renames = statusEdits ? storyStatusRenames(statusEdits, savedNames) : [];
  const removed = statusEdits ? removedStoryStatuses(statusEdits, savedNames) : [];

  const storiesRenamed = await prisma.$transaction(async (tx) => {
    if (removed.length > 0) {
      const inUse = await tx.task.count({
        where: { OR: removed.map((name) => ({ status: { equals: name, mode: "insensitive" as const } })) },
      });
      if (inUse > 0) {
        throw new PublicError(
          `${removed.join(", ")} ${removed.length === 1 ? "is" : "are"} still used by ${inUse} ${inUse === 1 ? "story" : "stories"}. Rename the status instead, or move those stories first.`,
          400,
        );
      }
    }

    let renamed = 0;
    if (renames.length > 0) {
      const matchOld = { OR: renames.map(({ from }) => ({ status: { equals: from, mode: "insensitive" as const } })) };
      const squads = await tx.task.findMany({ where: matchOld, select: { squadId: true }, distinct: ["squadId"] });
      // Two passes through placeholders so swapping two names cannot merge them.
      const placeholders = renames.map((_, index) => `__status_rename_${index}__`);
      for (const [index, { from }] of renames.entries()) {
        await tx.task.updateMany({
          where: { status: { equals: from, mode: "insensitive" } },
          data: { status: placeholders[index] },
        });
        await renameSnapshotStatus(tx, from, placeholders[index]);
      }
      for (const [index, { to }] of renames.entries()) {
        const result = await tx.task.updateMany({ where: { status: placeholders[index] }, data: { status: to } });
        renamed += result.count;
        await renameSnapshotStatus(tx, placeholders[index], to);
      }
      const squadIds = squads.map((row) => row.squadId);
      if (squadIds.length > 0) {
        await tx.sprintConfig.updateMany({ where: { squadId: { in: squadIds } }, data: { updatedAt: new Date() } });
      }
    }

    await tx.boardSettings.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID, mobileApps, storyStatuses },
      update: { mobileApps, storyStatuses },
    });
    return renamed;
  });

  setStoryStatusCatalog(storyStatuses);
  statusCatalogLoadedAt = Date.now();
  return { settings: { mobileApps, storyStatuses }, storiesRenamed };
};

const CATALOG_TTL_MS = 30_000;
let statusCatalogLoadedAt = 0;

/**
 * Make the status rules on this server use the saved status list (cached for 30 seconds).
 * Call before Jira work that reads or writes statuses. A read error keeps the list in use.
 */
export const ensureStoryStatusCatalog = async (): Promise<void> => {
  if (Date.now() - statusCatalogLoadedAt < CATALOG_TTL_MS) return;
  try {
    const { storyStatuses } = await readBoardSettings();
    setStoryStatusCatalog(storyStatuses);
    statusCatalogLoadedAt = Date.now();
  } catch (error) {
    // Keep the list already in use; the next request tries again.
    logHandledError("board_settings_read_failed", error);
  }
};
