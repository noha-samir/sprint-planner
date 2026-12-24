import type { Task } from "@/lib/scheduler/types";
import { parseJiraIssueKey } from "./issueKey";
import type { PlannedJiraParentUpdate, SquadJiraConfig } from "./types";

/**
 * True when a Jira field already holds text (plain string, option, or document).
 * @param value - Raw field value from a Jira issue.
 * @returns True when there is something to keep.
 */
export const jiraFieldHasText = (value: unknown): boolean => {
  if (value == null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.some((item) => jiraFieldHasText(item));
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if ("value" in record) return jiraFieldHasText(record.value);
    if (typeof record.name === "string") return record.name.trim().length > 0;
    if ("text" in record || "content" in record) return jiraFieldHasText(record.text ?? record.content);
    return Object.keys(record).length > 0;
  }
  return false;
};

/**
 * Branch name to send on push. Jira's text stays; the generated name is used only when the field is empty.
 * @param existing - Current Branch name on the Jira issue.
 * @param generated - Placeholder such as "ABC-123".
 * @returns The placeholder, or "" when the field must be left alone.
 */
export const branchNameToPush = (existing: unknown, generated: string): string =>
  jiraFieldHasText(existing) ? "" : generated.trim();

/**
 * Placeholder branch name written only when Jira's field is empty (the issue key, e.g. "ABC-123").
 * @param task - Planner story. The Jira key comes from its link.
 * @returns The issue key, or "" when the story has no Jira key.
 */
export const buildBranchName = (task: Task): string => {
  const issueKey = parseJiraIssueKey(task.storyLink);
  return issueKey ?? "";
};

/**
 * Map parent story values onto Jira custom field ids from squad config.
 * @param config - Squad Jira config (field ids, user-field flags).
 * @param parent - Planned parent values.
 * @param options.omitZeroDevelopmentEstimate - Leave the Development estimate untouched when it is 0
 *   (parent-only push: the planner has no dev work, so the dev side is not touched).
 * @returns Jira `fields` payload; empty when nothing is configured or set.
 */
export const buildParentJiraFieldPayload = (
  config: SquadJiraConfig,
  parent: PlannedJiraParentUpdate,
  options: { omitZeroDevelopmentEstimate?: boolean } = {},
): Record<string, unknown> => {
  const fields: Record<string, unknown> = {};
  const ids = config.parentStoryFields;
  const developmentHours =
    options.omitZeroDevelopmentEstimate && parent.developmentHours <= 0 ? null : parent.developmentHours;

  const setField = (fieldId: string, value: unknown) => {
    const trimmed = fieldId.trim();
    if (!trimmed || value === null || value === undefined) {
      return;
    }
    if (typeof value === "string" && !value.trim()) {
      return;
    }
    fields[trimmed] = value;
  };

  setField(ids.developmentEstimateHours, developmentHours);
  setField(ids.testingEstimateHours, parent.testingHours);
  setField(ids.branchName, parent.branchName);

  if (parent.productManagerName) {
    if (config.productManagerFieldIsUser && parent.productManagerJiraAccountId) {
      setField(ids.productManager, { accountId: parent.productManagerJiraAccountId });
    } else if (!config.productManagerFieldIsUser) {
      setField(ids.productManager, parent.productManagerName);
    }
  }

  if (parent.qcEngineerName) {
    if (config.qcEngineerFieldIsUser && parent.qcJiraAccountId) {
      setField(ids.qcEngineer, { accountId: parent.qcJiraAccountId });
    } else {
      setField(ids.qcEngineer, parent.qcEngineerName);
    }
  }

  return fields;
};
