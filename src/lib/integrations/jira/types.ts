import type { JiraSyncedFields } from "@/lib/scheduler/types";

export type JiraSubtaskRole = "fe" | "be" | "android" | "ios";

export interface JiraTaskSubtaskRef {
  key: string;
  role: JiraSubtaskRole;
  assigneeName: string;
  hours: number;
  /** Jira status name from the last pull/push; undefined when not known yet (e.g. just created). */
  status?: string;
}

/** A Jira sub-task without an [FE]/[BE]/[Android]/[IOS] tag: listed under the story, never counted or pushed. */
export interface JiraOtherSubtaskRef {
  key: string;
  summary: string;
  /** Jira status name from the last pull/push. */
  status?: string;
}

export interface TaskJiraMeta {
  parentIssueKey: string;
  lastPushedAt: string | null;
  /** ISO timestamp of the last successful pull from Jira. */
  lastPulledAt?: string | null;
  subtasks: JiraTaskSubtaskRef[];
  /** Every other sub-task Jira lists under the story (no role tag). Undefined = not read yet. */
  otherSubtasks?: JiraOtherSubtaskRef[];
  /** Push-relevant values as Jira held them after the last pull/push. */
  syncedFields?: JiraSyncedFields;
}

/** Jira custom field ids (e.g. customfield_10123) for the parent story. */
export interface JiraParentStoryFieldIds {
  developmentEstimateHours: string;
  testingEstimateHours: string;
  /** J-2: actual hours fields, read by Delivery and by Push's hours check (J-1). Never written by a plain Push. */
  developmentActualHours: string;
  testingActualHours: string;
  reviewTimeHours: string;
  qcEngineer: string;
  productManager: string;
  branchName: string;
}

export interface SquadJiraConfig {
  /** Jira Cloud site URL (e.g. https://your-domain.atlassian.net). */
  siteUrl: string;
  projectKey: string;
  issueTypeSubTask: string;
  productManagerName: string;
  /** Jira accountId for Product Manager when the field is a user picker. */
  productManagerJiraAccountId: string;
  parentStoryFields: JiraParentStoryFieldIds;
  /** When true, QC Engineer is a Jira user field (accountId). Otherwise plain text name. */
  qcEngineerFieldIsUser: boolean;
  /** When true, Product Manager is a Jira user field (accountId). Otherwise plain text name. */
  productManagerFieldIsUser: boolean;
  /** Required on subtask create — Jira custom field id (e.g. customfield_10001). */
  subtaskSquadFieldId: string;
  /** Jira select option id for Squad (e.g. 10001). */
  subtaskSquadOptionId: string;
  /** Jira issue type names left out of the Delivery report. */
  excludedDeliveryIssueTypes: string[];
  assigneeMap: Record<string, string>;
  /** ISO timestamp of last successful account sync from Jira (read-only for clients). */
  assigneesSyncedAt?: string | null;
}

export interface PlannedJiraSubtask {
  role: JiraSubtaskRole;
  assigneeName: string;
  jiraAccountId: string | null;
  hours: number;
  summary: string;
  existingKey?: string;
}

export interface PlannedJiraParentUpdate {
  qcEngineerName: string;
  qcJiraAccountId: string | null;
  developmentHours: number;
  testingHours: number;
  productManagerName: string;
  productManagerJiraAccountId: string | null;
  branchName: string;
}

/** Empty parent story field ids (none configured). */
export const defaultParentStoryFieldIds = (): JiraParentStoryFieldIds => ({
  developmentEstimateHours: "",
  testingEstimateHours: "",
  developmentActualHours: "",
  testingActualHours: "",
  reviewTimeHours: "",
  qcEngineer: "",
  productManager: "",
  branchName: "",
});

/** Empty client-safe defaults (all product settings live in SquadJiraConfig DB). */
export const defaultSquadJiraConfig = (): SquadJiraConfig => ({
  siteUrl: "",
  projectKey: "",
  issueTypeSubTask: "Sub-task",
  productManagerName: "",
  productManagerJiraAccountId: "",
  parentStoryFields: defaultParentStoryFieldIds(),
  qcEngineerFieldIsUser: true,
  productManagerFieldIsUser: true,
  subtaskSquadFieldId: "",
  subtaskSquadOptionId: "",
  excludedDeliveryIssueTypes: [],
  assigneeMap: {},
  assigneesSyncedAt: null,
});
