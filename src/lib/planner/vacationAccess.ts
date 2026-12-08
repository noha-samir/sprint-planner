export type VacationActor = {
  role: string;
  globalAdmin: boolean;
  squadRole: string | null;
  canWrite: boolean;
  accountId: string | null;
};

/**
 * Who may add, edit, or remove a home person's vacation on the open squad.
 * An engineering manager or super admin edits anyone. An editor edits only their own Jira account.
 * @param actor - Signed-in user on this squad.
 * @param targetAccountId - Home person's Jira account id.
 */
export const canEditPersonVacation = (actor: VacationActor, targetAccountId: string): boolean => {
  const target = targetAccountId.trim();
  if (!target || !actor.canWrite) return false;
  if (actor.globalAdmin || actor.role === "super_admin" || actor.role === "em" || actor.squadRole === "em") {
    return true;
  }
  if (actor.role !== "editor" && actor.squadRole !== "editor") return false;
  const own = actor.accountId?.trim() ?? "";
  return own.length > 0 && own === target;
};
