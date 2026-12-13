/**
 * Board version bumps for server-side people edits.
 *
 * A squad board's version is `SprintConfig.updatedAt`. Board saves send the version they loaded
 * (`baseUpdatedAt`) and get 409 when the server is newer. Edits that change Resource rows outside a
 * board save (borrow, add person, home moves, Jira renames) call `bumpBoardVersion` so a stale tab
 * gets 409 instead of overwriting them.
 *
 * The tab that made the edit should not get 409 for its own change. Routes wrap the work in
 * `trackBoardVersions` and return the changes; the client keeps the new version only when it had
 * already seen the previous one (`nextKnownBoardVersion` in boardVersionRule.ts).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { prisma } from "@/lib/db/prisma";
import { sanitizeSquadKey } from "@/lib/authz/permissions";
import type { BoardVersionChange, BoardVersionChanges } from "./boardVersionRule";

export type { BoardVersionChange, BoardVersionChanges } from "./boardVersionRule";

const tracker = new AsyncLocalStorage<Map<string, BoardVersionChange>>();

/**
 * Record one bump in the active tracker. A second bump on the same squad keeps the first
 * `previous` only when it continues from the last `current`; any gap means another writer.
 */
const record = (squadId: string, previous: string, current: string) => {
  const changes = tracker.getStore();
  if (!changes) return;
  const before = changes.get(squadId);
  if (!before) {
    changes.set(squadId, { previous, current });
    return;
  }
  changes.set(squadId, {
    previous: before.current === previous ? before.previous : null,
    current,
  });
};

/**
 * Move a squad's board version forward (always by at least 1 ms). No-op when the squad has no board yet.
 * @param squadId - Squad whose Resource rows changed.
 * @returns The change, or null when there is no board row.
 */
export const bumpBoardVersion = async (squadId: string): Promise<BoardVersionChange | null> => {
  const safe = sanitizeSquadKey(squadId);
  if (!safe) return null;
  const change = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ updatedAt: Date }>>`
      SELECT "updatedAt" FROM "SprintConfig" WHERE "squadId" = ${safe} FOR UPDATE
    `;
    const before = locked[0]?.updatedAt;
    if (!before) return null;
    const next = new Date(Math.max(Date.now(), before.getTime() + 1));
    await tx.sprintConfig.update({ where: { squadId: safe }, data: { updatedAt: next } });
    return { previous: before.toISOString(), current: next.toISOString() };
  });
  if (change?.previous) record(safe, change.previous, change.current);
  return change;
};

/**
 * Run work and collect every board version bump it makes.
 * @param work - Route work that may call `bumpBoardVersion`.
 * @returns The work's result and the changes per squad.
 */
export const trackBoardVersions = async <T>(
  work: () => Promise<T>,
): Promise<{ result: T; boardVersions: BoardVersionChanges }> => {
  const changes = new Map<string, BoardVersionChange>();
  const result = await tracker.run(changes, work);
  return { result, boardVersions: Object.fromEntries(changes) };
};
