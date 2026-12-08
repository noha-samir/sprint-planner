const PENDING_ACCESS_DOMAIN = "sprint-planner.local";

/** True when this Access email was stored because Jira did not return one yet. */
export const isPendingAccessEmail = (email: string): boolean =>
  email.trim().toLowerCase().endsWith(`@${PENDING_ACCESS_DOMAIN}`);

/**
 * A unique stand-in email so the person can be listed in Access before Jira shares an email.
 * @param accountId - Jira account id.
 * @param name - Roster name, used so the Access row is recognizable.
 */
export const pendingAccessEmail = (accountId: string, name: string): string => {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.|\.$/g, "")
    .slice(0, 40) || "person";
  const suffix = accountId.trim().toLowerCase().replace(/[^a-z0-9]+/g, "").slice(-10) || "account";
  return `${slug}.${suffix}@${PENDING_ACCESS_DOMAIN}`;
};
