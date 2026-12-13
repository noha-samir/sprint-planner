/** Matching a ticket's Jira Squad field against the configured squad option. */

/**
 * Option ids and labels on a Jira Squad select, including a multi-select.
 * @param fieldValue - The Squad field from a Jira issue, or null when it was not returned.
 * @returns Lower-cased ids and labels, empty when the field is unset.
 */
export const squadFieldTokens = (fieldValue: unknown): string[] => {
  const tokens = new Set<string>();
  const visit = (value: unknown) => {
    if (typeof value === "string" || typeof value === "number") {
      const token = String(value).trim().toLowerCase();
      if (token) tokens.add(token);
      return;
    }
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry);
      return;
    }
    if (!value || typeof value !== "object") return;
    const row = value as { id?: unknown; value?: unknown };
    if (typeof row.id === "string" || typeof row.id === "number") visit(row.id);
    if (typeof row.value === "string") visit(row.value);
  };
  visit(fieldValue);
  return [...tokens];
};

/**
 * Whether the Squad field is this squad.
 * @param fieldValue - Squad field payload.
 * @param squadOptionId - Option id configured for this squad.
 * @returns True or false when the field has a value, null when it is empty or missing.
 */
export const squadFieldMatches = (fieldValue: unknown, squadOptionId: string): boolean | null => {
  const tokens = squadFieldTokens(fieldValue);
  if (tokens.length === 0) return null;
  const expected = squadOptionId.trim().toLowerCase();
  return expected.length > 0 && tokens.includes(expected);
};

/**
 * Keep a ticket when its own Squad field is this squad.
 * A different value is another squad. An empty value is not this squad either.
 * squad-search already required the field in JQL, so a missing payload is kept.
 * @param fieldValue - Squad field payload.
 * @param squadOptionId - Option id configured for this squad.
 * @param source - Where the ticket was found.
 */
export const keepDeliverySquadIssue = (
  fieldValue: unknown,
  squadOptionId: string,
  source: "squad-search" | "parent-check",
): boolean => {
  const match = squadFieldMatches(fieldValue, squadOptionId);
  if (match === false) return false;
  if (match === true) return true;
  return source === "squad-search";
};
