import { readSquadJiraConfig, writeSquadJiraConfig } from "./configStore";
import {
  applyResourceJiraIdentities,
  clearSquadResourceNicknames,
  pruneAssigneeMapToRoster,
} from "./resourceJiraIdentity";
import type { SquadJiraConfig } from "./types";

/**
 * Persist explicit planner-name → Jira account mappings and rename to Jira display names.
 */
export const applyAssigneeMappings = async (
  squadId: string,
  mappings: Array<{ plannerName: string; accountId: string; displayName?: string }>,
): Promise<{ config: SquadJiraConfig; renames: Array<{ from: string; to: string }> }> => {
  await clearSquadResourceNicknames(squadId);
  const current = await readSquadJiraConfig(squadId);
  const assigneeMap = { ...current.assigneeMap };
  const identities = [];

  for (const row of mappings) {
    const name = row.plannerName.trim();
    const accountId = row.accountId.trim();
    const displayName = (row.displayName ?? row.plannerName).trim();
    if (!name || !accountId || !displayName) continue;

    for (const [existingName, existingId] of Object.entries(assigneeMap)) {
      if (
        existingId.trim() === accountId &&
        existingName.trim().toLowerCase() !== name.toLowerCase() &&
        existingName.trim().toLowerCase() !== displayName.toLowerCase()
      ) {
        throw Object.assign(
          new Error(`Jira account already mapped to "${existingName}"`),
          { status: 409 },
        );
      }
    }

    assigneeMap[name] = accountId;
    identities.push({ currentName: name, accountId, displayName });
  }

  await writeSquadJiraConfig(squadId, {
    ...current,
    assigneeMap,
    assigneesSyncedAt: new Date().toISOString(),
  });

  const identityResult = await applyResourceJiraIdentities(squadId, identities);
  const config = await pruneAssigneeMapToRoster(squadId);
  return { config, renames: identityResult.renames };
};
