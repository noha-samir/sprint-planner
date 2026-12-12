export const MISSING_JIRA_EMAIL = "Jira did not return an email.";

/**
 * True when sync found the person but still needs an email typed in.
 * @param result - Soft sync response from sync-person.
 */
export const isMissingJiraEmailSync = (result: {
  jiraSynced?: boolean;
  error?: string | null;
}): boolean =>
  result.jiraSynced === false &&
  Boolean(result.error?.trim().toLowerCase().includes("did not return an email"));
