/** Reads and saves the shared board settings (one `BoardSettings` row, id 1). */
import "server-only";

import { prisma } from "@/lib/db/prisma";
import { PublicError } from "@/lib/http/publicError";
import {
  BOARD_SETTINGS_DEFAULTS,
  mobileAppsErrors,
  normalizeMobileApps,
  type BoardSettings,
} from "./boardSettings";

const SETTINGS_ID = 1;

/** The shared board settings (defaults for anything not saved yet). */
export const readBoardSettings = async (): Promise<BoardSettings> => {
  const row = await prisma.boardSettings.findUnique({ where: { id: SETTINGS_ID } });
  return {
    mobileApps: row?.mobileApps == null ? BOARD_SETTINGS_DEFAULTS.mobileApps : normalizeMobileApps(row.mobileApps),
  };
};

/**
 * Save the shared board settings (super admin). Throws `PublicError(400)` when the list is not valid,
 * including when a saved app is missing (apps are hidden, never removed).
 */
export const writeBoardSettings = async (input: BoardSettings): Promise<BoardSettings> => {
  const mobileApps = normalizeMobileApps(input.mobileApps);
  const saved = await readBoardSettings();
  const errors = mobileAppsErrors(
    mobileApps,
    saved.mobileApps.map((app) => app.id),
  );
  if (errors.length > 0) throw new PublicError(errors.join(" "), 400);
  await prisma.boardSettings.upsert({
    where: { id: SETTINGS_ID },
    create: { id: SETTINGS_ID, mobileApps },
    update: { mobileApps },
  });
  return { mobileApps };
};
