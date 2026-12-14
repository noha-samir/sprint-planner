/** Jira issue reads for Pull: a parent's chosen fields, and a subtask's assignee and estimate hours. */
import { JiraApiError, jiraFetch } from "../client";
import { publicJiraErrorMessage } from "../jiraErrors";
import type { JiraApiCredentials } from "../credentials";
import {
  hoursFromJiraNumberField,
  hoursFromJiraTimetracking,
} from "../hours";
import { extractJiraUserField, type JiraUserField } from "./jiraUsers";

/** The fields of a Jira issue as Pull reads them; custom fields are keyed by field id. */
export type JiraIssueFields = {
  summary?: string;
  status?: { name?: string };
  assignee?: JiraUserField | null;
  timetracking?: {
    originalEstimateSeconds?: number | null;
    originalEstimate?: string | null;
  } | null;
  [customField: string]: unknown;
};

/** Loads the given fields of one Jira issue; throws a JiraApiError when Jira refuses. */
export const fetchIssueFields = async (
  credentials: JiraApiCredentials,
  issueKey: string,
  fieldIds: string[],
): Promise<JiraIssueFields> => {
  const unique = [...new Set(fieldIds.map((id) => id.trim()).filter(Boolean))];
  const response = await jiraFetch(
    credentials,
    `/issue/${encodeURIComponent(issueKey)}?fields=${encodeURIComponent(unique.join(","))}`,
  );
  if (!response.ok) {
    await response.text().catch(() => "");
    throw new JiraApiError(
      publicJiraErrorMessage(response.status, `Failed to load Jira issue ${issueKey}`),
      response.status,
    );
  }
  const body = (await response.json()) as { fields?: JiraIssueFields };
  return body.fields ?? {};
};

/** Reads a role subtask's assignee and hours (Development Estimate field first, then original estimate). */
export const readSubtaskDetails = async (
  credentials: JiraApiCredentials,
  issueKey: string,
  developmentEstimateFieldId: string,
): Promise<{ assignee: JiraUserField | null; hours: number }> => {
  const fields = ["assignee", "timetracking"];
  if (developmentEstimateFieldId.trim()) {
    fields.push(developmentEstimateFieldId.trim());
  }
  const issueFields = await fetchIssueFields(credentials, issueKey, fields);
  const fromCustom = hoursFromJiraNumberField(issueFields[developmentEstimateFieldId.trim()]);
  const fromTime = hoursFromJiraTimetracking(issueFields.timetracking);
  return {
    assignee: extractJiraUserField(issueFields.assignee),
    hours: fromCustom ?? fromTime ?? 0,
  };
};
