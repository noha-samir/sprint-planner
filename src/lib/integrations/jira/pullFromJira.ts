/**
 * Pull a story's status, hours and assignees from Jira (parent issue and role subtasks) into the planner.
 */
import type { Task } from "@/lib/scheduler/types";
import { isBlockedTaskStatus, isDiscopedTaskStatus, normalizeTaskStatus } from "@/lib/scheduler/taskStatus";
import type { PlannerPersonRef } from "@/lib/planner/resourceIdentity";
import {
  JiraApiError,
} from "./client";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { listParentSubtasks, matchAllRoleSubtasksFromSummaries, otherSubtasksFromChildren } from "./discoverSubtasks";
import { resolveParentStatusFromChildren } from "./parentStatusFromChildren";
import { readJiraIssueSprint } from "./jiraSprintRemote";
import { mapWithConcurrency } from "@/lib/async/mapWithConcurrency";
import { hoursFromJiraNumberField } from "./hours";
import { parseJiraIssueKey } from "./issueKey";
import { buildJiraSyncedFields } from "./syncedFields";
import type { JiraSubtaskRole, JiraTaskSubtaskRef, SquadJiraConfig, TaskJiraMeta } from "./types";
import { resolveIsEmStory } from "./emStoryFlag";
import { resolveIsPmStory } from "@/lib/planner/pmStoryFlag";
import { isStandaloneIssueType, isTechnicalTaskIssueType } from "@/lib/planner/taskIssueFilters";
import { fetchIssueFields, readSubtaskDetails } from "./pull/issueFields";
import { otherSquadFromField, squadRestFieldId } from "./squadOptionMatch";
import {
  engineeringAssigneeNames,
  extractJiraUserField,
  resolvePlannerNameFromJiraUser,
  toPlannerPeople,
  uniqueAssigneeNames,
} from "./pull/jiraUsers";

export type { BulkPullTaskResult, BulkPullFromJiraResult } from "./bulkPullMessages";
export {
  JIRA_BULK_PULL_SKIP_REASON,
  formatBulkPullConfirmMessage,
  formatBulkPullSummary,
  formatBulkPullSummaryModel,
  withDiscoverWarning,
} from "./bulkPullMessages";

/** Pull message part for a Jira person this squad does not have (home or borrowed, or in the assignee map). */
const NOT_IN_PEOPLE = "is not one of this squad's people (home or borrowed)";
const ADD_IN_PEOPLE = "Add or borrow them in My People, then pull again.";

export interface SyncTaskFromJiraResult {
  patch: Partial<Task>;
  jira: TaskJiraMeta;
  warnings: string[];
  /** Set when subtasks moved the parent status forward — Jira parent still needs a push. */
  statusFromChildren?: { from: string; to: string };
  /**
   * Set when Jira's Squad field gives the story to another squad (that squad's name). Nothing else is read and the
   * patch is empty: the board removes the story.
   */
  otherSquad?: string;
}

export { resolveHoursForDiscoveredTask } from "./pull/discoveredHours";
export { extractJiraUserField, resolvePlannerNameFromJiraUser } from "./pull/jiraUsers";

/**
 * Pull parent status, QC/hours, and FE/BE/MO subtask assignees/hours into a planner patch.
 * A planner story that is Blocked keeps its status (Jira's status and the subtasks do not change it).
 * emAccountId: resolved EM Jira account ID used to set isEmStory on the task.
 * pmAccountIds: resolved squad PM Jira account IDs used to set isPmStory on the task.
 */
export const syncTaskFromJira = async (
  task: Task,
  squadConfig: SquadJiraConfig,
  plannerPeople: PlannerPersonRef[] | string[] = [],
  emAccountId?: string | null,
  pmAccountIds?: string[] | null,
  /** Squad and signed-in email, so the squad's own Jira site is used (not the first configured one). */
  scope?: { squadId?: string | null; email?: string },
): Promise<SyncTaskFromJiraResult> => {
  if (isDiscopedTaskStatus(task.status)) {
    throw new JiraApiError("Discoped stories are not synced from Jira", 400);
  }

  const people = toPlannerPeople(plannerPeople);
  const parentIssueKey = parseJiraIssueKey(task.storyLink);
  if (!parentIssueKey) {
    throw new JiraApiError("Story link is not a valid Jira issue URL or key", 400);
  }

  const credentials = await requireJiraApiCredentials(scope?.squadId, scope?.email);
  const fieldIds = squadConfig.parentStoryFields;
  const squadFieldId = squadRestFieldId(squadConfig.subtaskSquadFieldId ?? "");
  const parentFieldList = [
    "summary",
    "status",
    "issuetype",
    "assignee",
    "parent",
    fieldIds.developmentEstimateHours,
    fieldIds.testingEstimateHours,
    fieldIds.qcEngineer,
    fieldIds.productManager,
    squadFieldId,
  ].filter((id): id is string => Boolean(id));

  const parentFields = await fetchIssueFields(credentials, parentIssueKey, parentFieldList);
  const warnings: string[] = [];

  // Jira gives the story to another squad: nothing more is read; the board removes it (Push refuses it too).
  const otherSquad =
    squadFieldId && squadConfig.subtaskSquadOptionId?.trim()
      ? otherSquadFromField(parentFields[squadFieldId], squadConfig.subtaskSquadOptionId)
      : null;
  if (otherSquad) {
    const jira = task.jira ?? { parentIssueKey, lastPushedAt: null, subtasks: [] };
    return { patch: {}, jira, warnings: [], otherSquad };
  }

  const statusName = parentFields.status?.name?.trim();
  const status = statusName ? normalizeTaskStatus(statusName) : undefined;
  if (statusName && isDiscopedTaskStatus(statusName)) {
    warnings.push(`Jira status is "${statusName}" — planner status was updated; Discoped still blocks future sync.`);
  }

  // A story Blocked on the dashboard stays Blocked until changed there; Jira's status only feeds the baseline.
  const keepPlannerBlocked = isBlockedTaskStatus(task.status);
  const patch: Partial<Task> = {};
  try {
    const sprint = await readJiraIssueSprint(credentials, parentIssueKey);
    patch.jiraSprintId = sprint.jiraSprintId;
    patch.jiraSprintName = sprint.jiraSprintName;
    patch.jiraSprintState = sprint.jiraSprintState;
  } catch {
    warnings.push(`Could not read the Jira sprint for ${parentIssueKey}`);
  }
  if (status && !keepPlannerBlocked) {
    patch.status = status;
  }

  const issueTypeName = (parentFields.issuetype as { name?: string } | null | undefined)?.name?.trim();
  if (issueTypeName) {
    patch.issueType = issueTypeName;
  }

  const summary = parentFields.summary?.trim() ?? "";
  if (summary && summary !== task.storyName.trim()) {
    patch.storyName = summary;
  }

  const parentAssignee = extractJiraUserField(parentFields.assignee);
  // Roster name when mapped so the people filter matches; Jira's display name otherwise, null when unassigned.
  patch.jiraAssigneeName = parentAssignee
    ? (resolvePlannerNameFromJiraUser(parentAssignee, squadConfig.assigneeMap, people)?.name ??
      parentAssignee.displayName ??
      null)
    : null;
  const assigneeAccountId = parentAssignee?.accountId;
  // Only update ownership flags when identity is resolved — empty ids would wrongly clear them.
  if (emAccountId?.trim()) {
    patch.isEmStory = resolveIsEmStory(emAccountId, assigneeAccountId, null);
  }
  if (pmAccountIds && pmAccountIds.length > 0) {
    patch.isPmStory = resolveIsPmStory(pmAccountIds, assigneeAccountId);
  }

  const qcHours = hoursFromJiraNumberField(parentFields[fieldIds.testingEstimateHours.trim()]);
  if (qcHours != null) {
    patch.qcHours = qcHours;
  }

  // Names Jira holds (planner name, or Jira label when off-roster) for the Needs push baseline.
  let jiraQcName = "";
  let jiraPmName = "";

  const qcUser = extractJiraUserField(parentFields[fieldIds.qcEngineer.trim()]);
  if (qcUser) {
    const resolved = resolvePlannerNameFromJiraUser(qcUser, squadConfig.assigneeMap, people);
    if (resolved) {
      patch.qcs = [resolved.name];
      jiraQcName = resolved.name;
      if (resolved.warning) {
        warnings.push(resolved.warning);
      }
    } else {
      const label = qcUser.displayName?.trim() || qcUser.accountId?.trim() || "unknown";
      jiraQcName = label;
      warnings.push(
        `QC engineer "${label}" in Jira ${NOT_IN_PEOPLE}, so the story's QC was not updated. ${ADD_IN_PEOPLE}`,
      );
    }
  }

  const pmUser = extractJiraUserField(parentFields[fieldIds.productManager.trim()]);
  if (pmUser) {
    const resolved = resolvePlannerNameFromJiraUser(pmUser, squadConfig.assigneeMap, people);
    if (resolved) {
      patch.productManagers = [resolved.name];
      jiraPmName = resolved.name;
      if (resolved.warning) {
        warnings.push(resolved.warning);
      }
    } else {
      const label = pmUser.displayName?.trim() || pmUser.accountId?.trim() || "unknown";
      jiraPmName = label;
      warnings.push(
        `Product manager "${label}" in Jira ${NOT_IN_PEOPLE}, so the story's PM was not updated. ${ADD_IN_PEOPLE}`,
      );
    }
  } else if (
    !squadConfig.productManagerFieldIsUser &&
    fieldIds.productManager.trim() &&
    typeof parentFields[fieldIds.productManager.trim()] === "string"
  ) {
    const pmText = (parentFields[fieldIds.productManager.trim()] as string).trim();
    jiraPmName = pmText;
    if (pmText) {
      const matched = people.find(
        (person) => person.name.trim().toLowerCase() === pmText.toLowerCase(),
      );
      if (matched) {
        patch.productManagers = [matched.name];
        jiraPmName = matched.name;
      } else {
        warnings.push(
          `Product manager "${pmText}" in Jira ${NOT_IN_PEOPLE}, so the story's PM was not updated. ${ADD_IN_PEOPLE}`,
        );
      }
    }
  }

  const children = await listParentSubtasks(credentials, parentIssueKey);

  // Subtask statuses can move the parent forward (To Do → In Progress → Ready for Review → Ready for Testing), never back.
  let statusFromChildren: SyncTaskFromJiraResult["statusFromChildren"];
  if (status && !keepPlannerBlocked) {
    const childDriven = resolveParentStatusFromChildren(
      status,
      children.map((child) => child.status),
    );
    if (childDriven.status) {
      patch.status = childDriven.status;
      statusFromChildren = { from: status, to: childDriven.status };
    } else if (childDriven.warning) {
      warnings.push(childDriven.warning);
    }
  }

  const developmentEstimateFieldId = fieldIds.developmentEstimateHours;
  const roleKeys = matchAllRoleSubtasksFromSummaries(children);
  const childStatusByKey = new Map(children.map((child) => [child.key, child.status]));

  const readRole = async (
    role: JiraSubtaskRole,
    key: string,
  ): Promise<JiraTaskSubtaskRef | null> => {
    try {
      const details = await readSubtaskDetails(credentials, key, developmentEstimateFieldId);
      const resolved = resolvePlannerNameFromJiraUser(
        details.assignee,
        squadConfig.assigneeMap,
        people,
      );
      if (resolved?.warning) {
        warnings.push(`${role.toUpperCase()} subtask ${key}: ${resolved.warning}`);
      }
      if (!details.assignee) {
        warnings.push(`${role.toUpperCase()} subtask ${key} has no assignee in Jira`);
      } else if (!resolved) {
        const label = details.assignee.displayName?.trim() || details.assignee.accountId?.trim() || "unknown";
        warnings.push(
          `${role.toUpperCase()} subtask ${key}: Jira assignee "${label}" ${NOT_IN_PEOPLE}. ${ADD_IN_PEOPLE}`,
        );
      }
      const status = childStatusByKey.get(key);
      return {
        key,
        role,
        assigneeName: resolved?.name ?? "",
        hours: details.hours,
        ...(status ? { status } : {}),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : `Failed to load Jira subtask ${key}`;
      warnings.push(`${role.toUpperCase()} subtask ${key}: ${message}`);
      return null;
    }
  };

  const applyRoleRefs = (
    role: JiraSubtaskRole,
    refs: JiraTaskSubtaskRef[],
    hoursKey: "feHours" | "beHours" | "androidHours" | "iosHours",
    assigneesKey: "feDevs" | "beDevs" | "androidDevs" | "iosDevs",
    missingWarning: string | null,
  ) => {
    if (refs.length === 0) {
      if (missingWarning) {
        warnings.push(missingWarning);
      }
      return;
    }
    patch[hoursKey] = refs.reduce((sum, ref) => sum + ref.hours, 0);
    const names = engineeringAssigneeNames(
      uniqueAssigneeNames(refs.map((ref) => ref.assigneeName)),
      people,
    );
    if (names.length > 0) {
      patch[assigneesKey] = names;
    }
    if (role === "ios") {
      patch.needsIos = true;
    }
  };

  const feRefs = (await mapWithConcurrency(roleKeys.fe, 4, (key) => readRole("fe", key))).filter(
    (item): item is JiraTaskSubtaskRef => item !== null,
  );
  const beRefs = (await mapWithConcurrency(roleKeys.be, 4, (key) => readRole("be", key))).filter(
    (item): item is JiraTaskSubtaskRef => item !== null,
  );
  const androidRefs = (await mapWithConcurrency(roleKeys.android, 4, (key) => readRole("android", key))).filter(
    (item): item is JiraTaskSubtaskRef => item !== null,
  );
  const iosRefs = (await mapWithConcurrency(roleKeys.ios, 4, (key) => readRole("ios", key))).filter(
    (item): item is JiraTaskSubtaskRef => item !== null,
  );

  const effectiveIssueType = patch.issueType ?? task.issueType;
  const standalone = isStandaloneIssueType(effectiveIssueType);
  const technical = isTechnicalTaskIssueType(effectiveIssueType);
  const requireFeBeSubtasks = !standalone;

  if (technical) {
    // Technical Task: Dev hours only — never assign FE/BE people (assignee may be any role).
    patch.feDevs = [];
    patch.beDevs = [];
    patch.beHours = 0;

    const feBeHours =
      feRefs.reduce((sum, ref) => sum + ref.hours, 0) +
      beRefs.reduce((sum, ref) => sum + ref.hours, 0);
    const parentDevHours = hoursFromJiraNumberField(
      parentFields[fieldIds.developmentEstimateHours.trim()],
    );
    if (feBeHours > 0) {
      patch.feHours = feBeHours;
    } else if (parentDevHours != null) {
      patch.feHours = parentDevHours;
    }

    applyRoleRefs(
      "android",
      androidRefs,
      "androidHours",
      "androidDevs",
      (task.androidDevs ?? []).some((name) => name.trim().length > 0)
        ? "No Android subtask"
        : null,
    );
    applyRoleRefs(
      "ios",
      iosRefs,
      "iosHours",
      "iosDevs",
      (task.iosDevs ?? []).some((name) => name.trim().length > 0) ? "No IOS subtask" : null,
    );
  } else {
    applyRoleRefs(
      "fe",
      feRefs,
      "feHours",
      "feDevs",
      requireFeBeSubtasks ? "No FE subtask" : null,
    );
    applyRoleRefs(
      "be",
      beRefs,
      "beHours",
      "beDevs",
      requireFeBeSubtasks ? "No BE subtask" : null,
    );
    applyRoleRefs(
      "android",
      androidRefs,
      "androidHours",
      "androidDevs",
      (task.androidDevs ?? []).some((name) => name.trim().length > 0)
        ? "No Android subtask"
        : null,
    );
    applyRoleRefs(
      "ios",
      iosRefs,
      "iosHours",
      "iosDevs",
      (task.iosDevs ?? []).some((name) => name.trim().length > 0)
        ? "No IOS subtask"
        : null,
    );

    // Parent Development Estimate → Dev hours (feHours) when no role hours yet.
    // Includes Stories with only a parent estimate (no [FE]/[BE]/…) so Details shows Dev.
    const parentDevHours = hoursFromJiraNumberField(
      parentFields[fieldIds.developmentEstimateHours.trim()],
    );
    const roleHoursTotal =
      (patch.feHours ?? 0) +
      (patch.beHours ?? 0) +
      (patch.androidHours ?? 0) +
      (patch.iosHours ?? 0);
    if (parentDevHours != null && roleHoursTotal <= 0) {
      patch.feHours = parentDevHours;
    }
  }

  const subtasks = [...feRefs, ...beRefs, ...androidRefs, ...iosRefs];
  // Children without a role tag are listed under the story too (not counted in hours, never pushed).
  const otherSubtasks = otherSubtasksFromChildren(children);
  // Baseline = what Jira holds: roles / fields the pull did not fill are empty in Jira, and the status is
  // Jira's own parent status, so planner-only values and child-driven moves still show "Needs push".
  const jiraHeldTask: Task = {
    ...task,
    ...patch,
    feHours: patch.feHours ?? 0,
    beHours: patch.beHours ?? 0,
    androidHours: patch.androidHours ?? 0,
    iosHours: patch.iosHours ?? 0,
    feDevs: patch.feDevs ?? [],
    beDevs: patch.beDevs ?? [],
    androidDevs: patch.androidDevs ?? [],
    iosDevs: patch.iosDevs ?? [],
    qcHours: patch.qcHours ?? 0,
    qcs: jiraQcName ? [jiraQcName] : [],
    productManagers: jiraPmName ? [jiraPmName] : [],
  };
  const jira: TaskJiraMeta = {
    parentIssueKey,
    lastPushedAt: task.jira?.lastPushedAt ?? null,
    lastPulledAt: new Date().toISOString(),
    subtasks,
    otherSubtasks,
    syncedFields: buildJiraSyncedFields(jiraHeldTask, status ?? jiraHeldTask.status),
  };
  patch.jira = jira;

  return { patch, jira, warnings, ...(statusFromChildren ? { statusFromChildren } : {}) };
};
