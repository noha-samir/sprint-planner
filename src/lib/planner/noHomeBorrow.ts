/** Query / modal value for borrow-only people with no home squad. */
export const NO_HOME_BORROW_SOURCE = "no-home";

/** Label shown on My People for borrowed people with no home squad. */
export const NO_HOME_SQUAD_LABEL = "No home";

/**
 * Filter float PersonHome rows to active Access people marked noHome.
 * Used by the borrow picker No home source.
 */
export const filterNoHomeBorrowPeople = <T extends { jiraAccountId: string; resourceName: string; squadId: string | null }>(
  homes: T[],
  usersByAccount: Map<string, { email: string; title: string | null; noHome: boolean; deletedAt: Date | string | null }>,
): Array<{ accountId: string; displayName: string; email: string; title: string | null }> =>
  homes.flatMap((home) => {
    if (home.squadId !== null) return [];
    const user = usersByAccount.get(home.jiraAccountId);
    if (!user || user.deletedAt || !user.noHome) return [];
    return [{
      accountId: home.jiraAccountId,
      displayName: home.resourceName,
      email: user.email,
      title: user.title,
    }];
  });

/**
 * Whether a PersonHome row can be borrowed onto the open squad.
 * Null home squad (borrow-only float) is allowed on any squad.
 */
export const canBorrowHomeOntoSquad = (
  home: { squadId: string | null } | null,
  borrowingSquadId: string,
): { ok: true } | { ok: false; reason: "missing" | "same-squad" } => {
  if (!home) return { ok: false, reason: "missing" };
  if (home.squadId === borrowingSquadId) return { ok: false, reason: "same-squad" };
  return { ok: true };
};

/** Roster label for a borrowed person's home. */
export const borrowedHomeSquadLabel = (squadName: string | null | undefined): string =>
  squadName?.trim() || NO_HOME_SQUAD_LABEL;
