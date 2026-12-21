/**
 * Fill Jira settings for new squads by copying them from a squad that is already connected.
 */
import { logHandledError } from "@/lib/logging/logger";
import { prisma } from "@/lib/db/prisma";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { sanitizeSquadKey } from "@/lib/authz/permissions";
import { notTestSquadJiraConfig, readSquadJiraConfig, writeSquadJiraConfig } from "./configStore";
import { searchJqlIssues } from "./jiraSearch";
import { searchJiraUsers } from "./userSearch";
import { optionIdMatchingName, squadOptionSearchJql, squadRestFieldId } from "./squadOptionMatch";
import type { SquadJiraConfig } from "./types";

export type SquadJiraProvisionInput = {
  id: string;
  name: string;
  pmEmails: string[];
};

const templateSquadId = async (): Promise<string | null> => {
  const row = await prisma.squadJiraConfig.findFirst({
    where: {
      siteUrl: { not: "" },
      projectKey: { not: "" },
      subtaskSquadFieldId: { not: "" },
      AND: [{ subtaskSquadOptionId: { not: null } }, { subtaskSquadOptionId: { not: "" } }],
      ...notTestSquadJiraConfig,
    },
    orderBy: { updatedAt: "desc" },
    select: { squadId: true },
  });
  return row?.squadId ?? null;
};

const firstProductManager = async (
  credentials: Awaited<ReturnType<typeof requireJiraApiCredentials>>,
  pmEmails: string[],
): Promise<{ displayName: string; accountId: string } | null> => {
  for (const email of pmEmails) {
    const trimmed = email.trim();
    if (!trimmed) continue;
    try {
      const users = await searchJiraUsers(credentials, trimmed);
      const user = users[0];
      if (user?.accountId && user.displayName) {
        return { displayName: user.displayName, accountId: user.accountId };
      }
    } catch (error) {
      logHandledError("jira_provision_user_lookup_failed", error);
      return null;
    }
  }
  return null;
};

const optionIdForSquadName = async (
  credentials: Awaited<ReturnType<typeof requireJiraApiCredentials>>,
  template: SquadJiraConfig,
  squadName: string,
): Promise<string | null> => {
  const jql = squadOptionSearchJql(template.projectKey, template.subtaskSquadFieldId, squadName);
  const fieldId = squadRestFieldId(template.subtaskSquadFieldId);
  if (!jql || !fieldId) return null;
  const issues = await searchJqlIssues(credentials, jql, 5, { fields: [fieldId], maxIssues: 5 });
  if (!issues) return null;
  for (const issue of issues) {
    const optionId = optionIdMatchingName(issue.fields?.[fieldId], squadName);
    if (optionId) return optionId;
  }
  return null;
};

/**
 * Copy Jira field ids from a squad that is already connected, and set this squad's option
 * from a Jira issue whose Squad field label matches the saved squad name.
 * Squads that already have an option id are left as saved.
 * @param squads - Squads just written from User Management.
 * @param sessionEmail - Super admin who is signed in with a Jira token.
 * @returns One message per squad that still needed Jira fields.
 */
export const provisionMissingSquadJiraConfigs = async (
  squads: SquadJiraProvisionInput[],
  sessionEmail: string,
): Promise<string[]> => {
  const messages: string[] = [];
  const pending: Array<{ id: string; name: string; pmEmails: string[]; current: SquadJiraConfig }> = [];
  for (const squad of squads) {
    const id = sanitizeSquadKey(squad.id);
    const name = squad.name.trim();
    if (!id || !name) continue;
    const current = await readSquadJiraConfig(id);
    if (current.subtaskSquadOptionId.trim()) continue;
    pending.push({ id, name, pmEmails: squad.pmEmails, current });
  }
  if (pending.length === 0) return messages;

  const templateId = await templateSquadId();
  if (!templateId) {
    return pending.map(
      (squad) =>
        `Jira fields for "${squad.name}" were not filled. Save Jira settings on a connected squad first, then save this squad again.`,
    );
  }
  const template = await readSquadJiraConfig(templateId);

  let credentials: Awaited<ReturnType<typeof requireJiraApiCredentials>>;
  try {
    credentials = await requireJiraApiCredentials(templateId, sessionEmail);
  } catch (error) {
    logHandledError("jira_provision_credentials_failed", error);
    return pending.map(
      (squad) =>
        `Jira fields for "${squad.name}" were not filled. Sign in with a Jira API token and save this squad again.`,
    );
  }

  for (const squad of pending) {
    try {
      const optionId = await optionIdForSquadName(credentials, template, squad.name);
      const productManager = await firstProductManager(credentials, squad.pmEmails);
      const source = squad.current.siteUrl.trim() ? squad.current : template;
      await writeSquadJiraConfig(squad.id, {
        ...source,
        assigneeMap: squad.current.assigneeMap,
        assigneesSyncedAt: squad.current.assigneesSyncedAt ?? null,
        subtaskSquadOptionId: optionId ?? "",
        productManagerName: productManager?.displayName || squad.current.productManagerName,
        productManagerJiraAccountId: productManager?.accountId || squad.current.productManagerJiraAccountId,
      });
      messages.push(
        optionId
          ? `Jira fields for "${squad.name}" were filled from Jira. Squad option ${optionId}.`
          : `Jira field ids for "${squad.name}" were copied. No Jira ticket has Squad "${squad.name}", so set the Squad option under People & Jira.`,
      );
    } catch (error) {
      logHandledError("jira_provision_fields_failed", error);
      messages.push(`Jira fields for "${squad.name}" could not be filled. Set them under People & Jira.`);
    }
  }
  return messages;
};
