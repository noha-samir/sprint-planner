/**
 * Pure board-version types and the client rule for adopting a version after a server-side people edit.
 * Kept free of server imports so client code can use it.
 */

/** One squad's version change. `previous` is null when someone else saved in between (do not adopt). */
export type BoardVersionChange = { previous: string | null; current: string };

/** Changes per squad id, returned to the client as `boardVersions`. */
export type BoardVersionChanges = Record<string, BoardVersionChange>;

/**
 * The version a tab should keep after a server-side edit it made itself.
 * Adopt `current` only when the tab had already seen `previous` (so it is not skipping someone else's save).
 * @param known - The tab's last known server version.
 * @param change - The change the route returned for the open squad.
 * @returns The new known version, or `known` unchanged.
 */
export const nextKnownBoardVersion = (
  known: string | null,
  change: BoardVersionChange | undefined,
): string | null => {
  if (!change?.previous || !known) return known;
  const knownMs = Date.parse(known);
  const previousMs = Date.parse(change.previous);
  const currentMs = Date.parse(change.current);
  if (![knownMs, previousMs, currentMs].every(Number.isFinite)) return known;
  if (knownMs < previousMs || knownMs >= currentMs) return known;
  return change.current;
};
