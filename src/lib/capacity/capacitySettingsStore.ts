/** Reads and saves the shared capacity settings (one `CapacitySettings` row, id 1). */
import "server-only";

import { prisma } from "@/lib/db/prisma";
import { PublicError } from "@/lib/http/publicError";
import { normalizeReservedActivities, reservedActivitiesErrors, type ReservedActivity } from "./activities";

const SETTINGS_ID = 1;

/** The capacity settings every squad shares. */
export type CapacitySettings = { reservedActivities: ReservedActivity[] };

/** The shared reserved activities (an empty list when nothing is saved). */
export const readCapacitySettings = async (): Promise<CapacitySettings> => {
  const row = await prisma.capacitySettings.findUnique({ where: { id: SETTINGS_ID } });
  return { reservedActivities: normalizeReservedActivities(row?.reservedActivities ?? null) };
};

/**
 * Save the shared reserved activities (super admin). Throws `PublicError(400)` when the list is not valid.
 * @returns The saved settings.
 */
export const writeCapacitySettings = async (change: { reservedActivities: unknown }): Promise<CapacitySettings> => {
  const reservedActivities = normalizeReservedActivities(change.reservedActivities);
  const errors = reservedActivitiesErrors(reservedActivities);
  if (errors.length > 0) throw new PublicError(errors.join(" "), 400);
  await prisma.capacitySettings.upsert({
    where: { id: SETTINGS_ID },
    create: { id: SETTINGS_ID, reservedActivities },
    update: { reservedActivities },
  });
  return { reservedActivities };
};
