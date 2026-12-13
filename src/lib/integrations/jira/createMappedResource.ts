import { logHandledError } from "@/lib/logging/logger";
import { PublicError } from "@/lib/http/publicError";
import { ensureBorrowedAccessProfile, grantReviewerAccess } from "@/lib/access/grantReviewerAccess";
import { personTitleOrNull } from "@/lib/access/personTitle";
import { prisma } from "@/lib/db/prisma";
import { bumpBoardVersion } from "@/lib/planner/boardVersion";
import type { ResourceType } from "@/lib/scheduler/types";
import { squadSprintCapacityHours } from "@/lib/planner/sprintSettingsStore";
import { readSquadJiraConfig, writeSquadJiraConfig } from "./configStore";
import {
  applyResourceJiraIdentities,
  pruneAssigneeMapToRoster,
} from "./resourceJiraIdentity";
import type { SquadJiraConfig } from "./types";
import { linkPersonKeys } from "@/lib/planner/personIdentity";
import { recordMembershipOnAdd } from "@/lib/planner/personRoster";
import { syncPersonFromAccount } from "./syncPersonAccount";

const normalizeName = (value: string) => value.trim().toLowerCase();

export type MappedResourceResult = {
  resource: {
    name: string;
    type: ResourceType;
    ownershipMode: "shared" | "fullyMine";
    ourSquadHours: number;
    capacityHours: number;
    jiraAccountId: string;
  };
  config: SquadJiraConfig;
  renames: Array<{ from: string; to: string }>;
};

/**
 * Create a roster person from an exact Jira account pick.
 * Rejects duplicate accountId or displayName (case-insensitive) in the squad.
 */
export const createMappedResource = async (
  squadId: string,
  params: {
    type: ResourceType;
    accountId: string;
    displayName: string;
    capacityHours: number;
    intent?: "home" | "borrow";
    /** Real email when Jira hides it. Stored on Access and used for Jira synced. */
    email?: string | null;
  },
): Promise<MappedResourceResult> => {
  const safe = squadId.trim();
  const accountId = params.accountId.trim();
  const displayName = params.displayName.trim();
  const accessEmail = params.email?.trim().toLowerCase() || null;
  const intent = params.intent === "borrow" ? "borrow" : "home";
  const capacityHours = Math.max(
    0,
    Math.min(await squadSprintCapacityHours(safe), Number(params.capacityHours) || 0),
  );

  if (!safe || !accountId || !displayName) {
    throw new PublicError("Missing squad, account, or display name");
  }
  if (accessEmail && !accessEmail.includes("@")) {
    throw new PublicError("Enter a real email for this person.", 400);
  }

  const current = await readSquadJiraConfig(safe);
  for (const [name, mappedId] of Object.entries(current.assigneeMap)) {
    if (mappedId.trim() === accountId) {
      throw new PublicError(`Jira account already mapped to "${name}"`, 409);
    }
  }

  const existing = await prisma.resource.findMany({
    where: { squadId: safe },
    select: { id: true, name: true, jiraAccountId: true },
  });
  const accountTaken = existing.find((row) => row.jiraAccountId === accountId);
  if (accountTaken) {
    throw new PublicError(`Person already on this squad as "${accountTaken.name}"`, 409);
  }
  const nameTaken = existing.find((row) => normalizeName(row.name) === normalizeName(displayName));
  if (nameTaken) {
    throw new PublicError(`Resource "${nameTaken.name}" already exists`, 409);
  }

  const membership = await recordMembershipOnAdd(safe, accountId, displayName, intent);
  if (intent === "home") {
    try {
      await grantReviewerAccess(safe, accountId, personTitleOrNull(params.type), accessEmail);
    } catch (error) {
      await prisma.personHome.deleteMany({ where: { jiraAccountId: accountId, squadId: safe } });
      throw error;
    }
  } else {
    try {
      await ensureBorrowedAccessProfile(safe, accountId, displayName, accessEmail);
    } catch (error) {
      await prisma.personBorrow.deleteMany({ where: { homeAccountId: accountId, borrowingSquadId: safe } });
      throw error;
    }
  }
  const type = (membership.typeFromHome as ResourceType | null) ?? params.type;
  const joinedHours = intent === "borrow" ? 0 : capacityHours;

  const created = await prisma.resource.create({
    data: {
      squadId: safe,
      name: displayName,
      type,
      ownershipMode: intent === "borrow" ? "shared" : "fullyMine",
      ourSquadHours: joinedHours,
      capacityHours: joinedHours,
      nickname: null,
      jiraAccountId: accountId,
    },
    select: { id: true },
  });

  await linkPersonKeys({
    accountId,
    email: accessEmail,
    resourceIds: [created.id],
    squadId: safe,
    resourceName: displayName,
  });

  const assigneeMap = { ...current.assigneeMap, [displayName]: accountId };
  await writeSquadJiraConfig(safe, {
    ...current,
    assigneeMap,
    assigneesSyncedAt: new Date().toISOString(),
  });

  const identityResult = await applyResourceJiraIdentities(safe, [
    { currentName: displayName, accountId, displayName },
  ]);
  const renamedTo =
    identityResult.renames.find((row) => row.from === displayName)?.to ?? displayName;
  await linkPersonKeys({
    accountId,
    email: accessEmail,
    squadId: safe,
    resourceName: renamedTo,
  });
  const config = await pruneAssigneeMapToRoster(safe);
  try {
    await syncPersonFromAccount(safe, renamedTo, accountId, accessEmail);
  } catch (error) {
    logHandledError("person_jira_sync_failed", error);
    // The person stays on the roster. The lookup stores Needs sync when it can.
  }

  await bumpBoardVersion(safe);

  return {
    resource: {
      name: renamedTo,
      type,
      ownershipMode: intent === "borrow" ? "shared" : "fullyMine",
      ourSquadHours: joinedHours,
      capacityHours: joinedHours,
      jiraAccountId: accountId,
    },
    config,
    renames: identityResult.renames,
  };
};
