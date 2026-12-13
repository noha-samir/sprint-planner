/**
 * Row-diff and capacity-row helpers for a board save: bulk rewrite switch and the member rows kept on save.
 */
import { type OwnershipMode, type ResourceType } from "@prisma/client";
import { type RowDiff } from "../boardRows";

/** Above this many changed rows, one delete plus one insert beats a round trip per row. */
const BULK_REWRITE_THRESHOLD = 25;

/**
 * When many rows changed (a reorder, or the first save after a column was added), rewrite them in bulk:
 * the changed rows join the removed and added lists. Links to them are restored by name after the save.
 * @param diff - The row diff.
 * @param keyOf - Key of a row (task id or person name).
 */
export const bulkIfMany = <T>(diff: RowDiff<T>, keyOf: (row: T) => string): RowDiff<T> =>
  diff.changed.length > BULK_REWRITE_THRESHOLD
    ? { removed: [...diff.removed, ...diff.changed.map(keyOf)], added: [...diff.added, ...diff.changed], changed: [] }
    : diff;

/**
 * Saved capacity rows to keep although the incoming board does not list them: the person still has a home or
 * borrow on this squad, and no incoming row has their account id or name.
 * @param previous - Rows saved before this write.
 * @param incoming - Rows this write is about to save.
 * @param memberAccounts - Jira account ids with a home or borrow on the squad.
 * @returns The previous rows to re-insert.
 */
export const pickKeptMemberResources = <T extends { name: string; jiraAccountId: string | null }>(
  previous: T[],
  incoming: Array<{ name: string; jiraAccountId: string | null }>,
  memberAccounts: Set<string>,
): T[] => {
  const incomingAccounts = new Set(
    incoming.map((row) => row.jiraAccountId).filter((id): id is string => Boolean(id)),
  );
  const incomingNames = new Set(incoming.map((row) => row.name.trim().toLowerCase()));
  return previous.filter(
    (row) =>
      Boolean(row.jiraAccountId) &&
      memberAccounts.has(row.jiraAccountId as string) &&
      !incomingAccounts.has(row.jiraAccountId as string) &&
      !incomingNames.has(row.name.trim().toLowerCase()),
  );
};

/** A capacity row the save kept because its person still belongs to the squad, though the client did not send it. */
export type KeptPlannerResource = {
  name: string;
  type: ResourceType;
  capacityHours?: number;
  ownershipMode?: OwnershipMode;
  ourSquadHours?: number;
  nickname?: string;
  jiraAccountId: string;
};
