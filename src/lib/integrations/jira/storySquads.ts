/** Reads the Jira Squad field of board stories to find the ones Jira gives to another squad. */
import type { JiraApiCredentials } from "./credentials";
import { parseJiraIssueKey } from "./issueKey";
import { quoteJql, searchJqlIssues } from "./jiraSearch";
import { otherSquadFromField, squadRestFieldId } from "./squadOptionMatch";
import type { SquadJiraConfig } from "./types";

const KEY_CHUNK = 100;

/** Result of a Squad check: whether the squad has a Squad field set up, and the other squad per story key. */
export type StorySquadCheck = {
  /** False when this squad has no Squad field or option under Squad → Jira fields (nothing is checked). */
  configured: boolean;
  /** Issue key → the squad Jira names when it is not this squad, or null when it is this squad (or empty). */
  otherSquadByKey: Record<string, string | null>;
};

/**
 * Read the Squad field of the given stories (one search per 100 keys, Squad field only).
 * Keys Jira does not return (deleted, no access) are left out of the result.
 * @param credentials - Jira API credentials of the signed-in user.
 * @param config - This squad's Jira config (Squad field id and option id).
 * @param issueKeys - Story keys or links.
 * @returns The check, or null when a Jira search failed.
 */
export const findOtherSquadStories = async (
  credentials: JiraApiCredentials,
  config: Pick<SquadJiraConfig, "subtaskSquadFieldId" | "subtaskSquadOptionId">,
  issueKeys: string[],
): Promise<StorySquadCheck | null> => {
  const fieldId = squadRestFieldId(config.subtaskSquadFieldId ?? "");
  const ownOptionId = (config.subtaskSquadOptionId ?? "").trim();
  if (!fieldId || !ownOptionId) return { configured: false, otherSquadByKey: {} };

  const keys = [
    ...new Set(issueKeys.map((raw) => parseJiraIssueKey(raw)?.toUpperCase()).filter((key): key is string => !!key)),
  ];
  const otherSquadByKey: Record<string, string | null> = {};
  for (let offset = 0; offset < keys.length; offset += KEY_CHUNK) {
    const chunk = keys.slice(offset, offset + KEY_CHUNK);
    const found = await searchJqlIssues(credentials, `key in (${chunk.map(quoteJql).join(", ")})`, KEY_CHUNK, {
      fields: [fieldId],
    });
    if (!found) return null;
    for (const issue of found) {
      const key = issue.key?.trim().toUpperCase();
      if (key) otherSquadByKey[key] = otherSquadFromField(issue.fields?.[fieldId], ownOptionId);
    }
  }
  return { configured: true, otherSquadByKey };
};
