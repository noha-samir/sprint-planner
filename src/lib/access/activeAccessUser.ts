/**
 * Soft-deleted Access accounts stay in the registry for cleanup but leave pickers.
 * @param user - Access user fields that may include deletedAt.
 */
export const isActiveAccessUser = (user: {
  deletedAt?: string | Date | null;
  plannerAccess?: boolean;
}): boolean => {
  if (user.deletedAt) return false;
  return true;
};

/**
 * True when the account should appear in task/borrow/mention dropdowns.
 * Soft-deleted people are always excluded.
 */
export const isAssignableAccessUser = (user: {
  deletedAt?: string | Date | null;
  plannerAccess?: boolean;
}): boolean => isActiveAccessUser(user);
