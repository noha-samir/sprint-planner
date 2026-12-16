/**
 * The squad picked on the sign-in page, handed to the app once after the redirect. A super admin's last open squad is
 * remembered in the browser; without this hand-off it would win over the squad they just picked.
 */
const SIGN_IN_SQUAD_KEY = "sprint-planner:signed-in-squad";

/** Remember the squad picked at sign-in (until the app reads it). */
export const rememberSignInSquad = (squadId: string): void => {
  try {
    if (squadId) sessionStorage.setItem(SIGN_IN_SQUAD_KEY, squadId);
    else sessionStorage.removeItem(SIGN_IN_SQUAD_KEY);
  } catch {
    // Storage blocked: the app keeps the last open squad.
  }
};

/** The squad picked at sign-in, read once (later calls return null). */
export const takeSignInSquad = (): string | null => {
  try {
    const squadId = sessionStorage.getItem(SIGN_IN_SQUAD_KEY);
    sessionStorage.removeItem(SIGN_IN_SQUAD_KEY);
    return squadId?.trim() || null;
  } catch {
    return null;
  }
};
