import { prisma } from "@/lib/db/prisma";
import { ensureRosterAccessProfiles } from "./ensureRosterAccessProfiles";
import { ensureSquadLeadAccessProfiles } from "./ensureSquadLeadAccessProfile";
import { invalidateAccessRegistryCache } from "./registry";

let ensuredOnce: Promise<{ leadCreated: number; rosterCreated: number }> | null = null;

/**
 * Create Access User rows for squad EM/PM emails and PersonHome roster people that are missing.
 * @returns Counts of profiles created.
 */
export const ensureMissingAccessProfiles = async (): Promise<{
  leadCreated: number;
  rosterCreated: number;
}> => {
  const squads = await prisma.squad.findMany({
    select: { id: true, emEmail: true, pmEmails: true },
  });
  const leads = await ensureSquadLeadAccessProfiles(squads);
  const roster = await ensureRosterAccessProfiles();
  if (leads.created > 0 || roster.created > 0) {
    invalidateAccessRegistryCache();
  }
  return { leadCreated: leads.created, rosterCreated: roster.created };
};

/** Run ensure once per server process; retries after failure. */
export const ensureMissingAccessProfilesOnce = (): Promise<{
  leadCreated: number;
  rosterCreated: number;
}> => {
  if (!ensuredOnce) {
    ensuredOnce = ensureMissingAccessProfiles().catch((error) => {
      ensuredOnce = null;
      throw error;
    });
  }
  return ensuredOnce;
};
