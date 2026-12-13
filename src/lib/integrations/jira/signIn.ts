/** Jira sign-in check: a person signs in with their email and their own Jira API key. */
import { normalizeJiraSiteUrl } from "./credentials";
import { jiraFetch } from "./client";
import { resolveJiraSiteUrl } from "./configStore";

export type JiraMyselfProfile = {
  accountId: string;
  email: string;
  displayName: string;
};

/**
 * Validate Atlassian email + API token via GET /rest/api/3/myself.
 * Site URL comes from SquadJiraConfig in the database.
 */
export const verifyJiraEmailAndApiKey = async (
  email: string,
  apiToken: string,
): Promise<JiraMyselfProfile | null> => {
  const siteUrl = normalizeJiraSiteUrl(await resolveJiraSiteUrl());
  const normalizedEmail = email.trim().toLowerCase();
  const token = apiToken.trim();
  if (!siteUrl || !normalizedEmail || !token) {
    return null;
  }

  const response = await jiraFetch({ siteUrl, email: normalizedEmail, apiToken: token }, "/myself");
  if (!response.ok) {
    return null;
  }

  const body = (await response.json()) as {
    accountId?: string;
    emailAddress?: string;
    displayName?: string;
  };
  const accountId = body.accountId?.trim();
  if (!accountId) {
    return null;
  }
  const jiraEmail = (body.emailAddress ?? normalizedEmail).trim().toLowerCase();
  if (jiraEmail && jiraEmail !== normalizedEmail) {
    return null;
  }

  return {
    accountId,
    email: normalizedEmail,
    displayName: body.displayName?.trim() || normalizedEmail,
  };
};
