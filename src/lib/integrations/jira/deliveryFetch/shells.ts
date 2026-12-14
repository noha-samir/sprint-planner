/** Delivery report search: Jira search hits turned into issue shells, with the Squad field and exclusion gates. */
import type { JiraApiCredentials } from "../credentials";
import { JiraApiError } from "../client";
import { hoursFromJiraNumberField } from "../hours";
import { publicJiraErrorMessage } from "../jiraErrors";
import { searchJqlIssues, type SearchJqlIssue } from "../jiraSearch";
import { isExcludedDeliveryTicket, keepDeliverySquadIssue } from "../deliveryReport";

const SEARCH_PAGE = 100;

/** One issue as the delivery search returns it, before changelog and sprints are read. */
export type IssueShell = {
  key: string;
  issueId: string | null;
  summary: string;
  issueType: string;
  status: string;
  statusCategoryChangeDate: string | null;
  created: string | null;
  parentKey: string | null;
  parentType: string | null;
  parentSummary: string | null;
  estimatedDevelopmentHours: number | null;
  estimatedTestingHours: number | null;
  isSubtask: boolean;
};

const parentOf = (
  parent: { key?: string; fields?: { summary?: string; issuetype?: { name?: string } } } | null | undefined,
): Pick<IssueShell, "parentKey" | "parentType" | "parentSummary"> => ({
  parentKey: parent?.key?.trim().toUpperCase() || null,
  parentType: parent?.fields?.issuetype?.name ?? null,
  parentSummary: parent?.fields?.summary?.trim() || null,
});

const shellFromSearch = (
  issue: SearchJqlIssue,
  developmentFieldId: string,
  testingFieldId: string,
  includeSubtasks: boolean,
  keepExcluded = false,
  excludedIssueTypes: readonly string[] = [],
): IssueShell | null => {
  const key = issue.key?.trim().toUpperCase();
  const isSubtask = issue.fields?.issuetype?.subtask === true;
  if (
    !key ||
    (!includeSubtasks && isSubtask) ||
    (!keepExcluded &&
      isExcludedDeliveryTicket(
        issue.fields?.issuetype?.name,
        issue.fields?.summary,
        issue.fields?.status?.name,
        excludedIssueTypes,
      ))
  ) {
    return null;
  }
  const fields = issue.fields ?? {};
  const parent = parentOf(fields.parent as { key?: string; fields?: { summary?: string; issuetype?: { name?: string } } } | null);
  const changed = fields.statuscategorychangedate;
  const rawId = (issue as { id?: unknown }).id;
  return {
    key,
    issueId: typeof rawId === "string" || typeof rawId === "number" ? String(rawId) : null,
    summary: fields.summary?.trim() || key,
    issueType: fields.issuetype?.name?.trim() || "Story",
    status: fields.status?.name?.trim() || "",
    statusCategoryChangeDate: typeof changed === "string" ? changed : null,
    created: typeof fields.created === "string" ? fields.created : null,
    ...parent,
    estimatedDevelopmentHours: developmentFieldId ? hoursFromJiraNumberField(fields[developmentFieldId]) : null,
    estimatedTestingHours: testingFieldId ? hoursFromJiraNumberField(fields[testingFieldId]) : null,
    isSubtask,
  };
};

/**
 * REST field id for the Squad custom field. JQL uses cf[n]; search fields need customfield_n.
 * @param raw - Value stored on the squad config.
 */
export const squadRestFieldId = (raw: string): string | null => {
  const trimmed = raw.trim();
  const custom = trimmed.match(/^customfield_(\d+)$/i);
  if (custom) return `customfield_${custom[1]}`;
  if (/^\d+$/.test(trimmed)) return `customfield_${trimmed}`;
  const clause = trimmed.match(/^cf\[(\d+)\]$/i);
  if (clause) return `customfield_${clause[1]}`;
  return null;
};

/** Runs a delivery JQL search and returns the matching issue shells, deduplicated and gated by squad; truncated when maxIssues was hit. */
export const searchShells = async (
  credentials: JiraApiCredentials,
  jql: string,
  developmentFieldId: string,
  testingFieldId: string,
  maxIssues?: number,
  squadGate?: { fieldId: string; optionId: string; source: "squad-search" | "parent-check" },
  includeSubtasks = false,
  keepExcluded = false,
  excludedIssueTypes: readonly string[] = [],
): Promise<{ shells: IssueShell[]; truncated: boolean }> => {
  const fields = ["summary", "issuetype", "status", "parent", "statuscategorychangedate", "created"];
  if (developmentFieldId) fields.push(developmentFieldId);
  if (testingFieldId) fields.push(testingFieldId);
  if (squadGate?.fieldId) fields.push(squadGate.fieldId);
  const searched = await searchJqlIssues(credentials, jql, SEARCH_PAGE, {
    fields,
    ...(maxIssues != null ? { maxIssues: maxIssues + 1 } : {}),
  });
  if (!searched) {
    throw new JiraApiError(publicJiraErrorMessage(502, "Failed to search Jira for the delivery report."), 502);
  }
  const truncated = maxIssues != null && searched.length > maxIssues;
  const shells: IssueShell[] = [];
  const seen = new Set<string>();
  for (const issue of maxIssues != null ? searched.slice(0, maxIssues) : searched) {
    const shell = shellFromSearch(
      issue,
      developmentFieldId,
      testingFieldId,
      includeSubtasks,
      keepExcluded,
      excludedIssueTypes,
    );
    if (!shell || seen.has(shell.key)) continue;
    if (
      squadGate &&
      !keepDeliverySquadIssue(issue.fields?.[squadGate.fieldId], squadGate.optionId, squadGate.source)
    ) {
      continue;
    }
    seen.add(shell.key);
    shells.push(shell);
  }
  return { shells, truncated };
};
