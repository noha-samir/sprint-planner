/**
 * Push a planner story to Jira: create or update its role subtasks, then update the parent fields and status.
 */
import { readBoardSettings } from "@/lib/settings/boardSettingsStore";
import type { Task } from "@/lib/scheduler/types";
import {
  createJiraSubtask,
  getJiraIssueFieldValue,
  JiraApiError,
  updateJiraParentIssue,
  updateJiraSubtask,
} from "./client";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import {
  listParentSubtasks,
  listParentSubtasksFromIssue,
  matchAllRoleSubtasksFromSummaries,
  mergeDiscoveredIntoJiraMeta,
  otherSubtasksFromChildren,
} from "./discoverSubtasks";
import { parseJiraIssueKey, projectKeyFromIssueKey } from "./issueKey";
import { taskHasJiraDevWork } from "./syncEligibility";
import { buildJiraSyncedFields, listJiraPendingChanges } from "./syncedFields";
import { branchNameToPush, buildParentJiraFieldPayload } from "./parentFields";
import { readSubtasksForCheck, subtaskFinalTargets } from "./pushCheck";
import { subtaskFinalCandidates } from "./subtaskDone";
import { pushPlannerStatusToJira } from "./syncIssueStatus";
import { isSameJiraStatus } from "./statusMap";
import { isDiscopedTaskStatus } from "@/lib/scheduler/taskStatus";
import { resolveParentStatusFromChildren } from "./parentStatusFromChildren";
import {
  buildParentIssuePlan,
  buildSubtaskPlan,
  isPlannedSubtaskUnchanged,
  subtaskPlanAssigneeErrors,
  subtaskPlanWarnings,
  unmappedAssigneeNamesForSync,
} from "./subtaskPlan";
import { warningsForUnmappedPlannerNames } from "./userSearch";
import { fetchIssueFields } from "./pull/issueFields";
import { otherSquadFromField, squadRestFieldId } from "./squadOptionMatch";
import { applyTransitionHours } from "./transitionHours";
import type { JiraHoursRules, TransitionHoursValues } from "@/lib/settings/jiraHoursRules";
import type { JiraApiCredentials } from "./credentials";
import type { SquadJiraConfig, TaskJiraMeta } from "./types";

export type { BulkSyncTaskResult, BulkSyncToJiraResult, JiraBulkSkipReason } from "./bulkSyncMessages";
export {
  JIRA_BULK_SKIP_REASON,
  formatBulkSyncConfirmMessage,
  formatBulkSyncSummary,
  formatBulkSyncSummaryModel,
  bulkSyncHasPartialWarnings,
  bulkSyncHasActionErrors,
} from "./bulkSyncMessages";

export interface SyncTaskToJiraResult {
  jira: TaskJiraMeta;
  warnings: string[];
  errors: string[];
  /** True when Jira parent status now matches the pushed status (already equal or transitioned). */
  statusSynced: boolean;
  /** Set when the subtasks were further along than the planner, so their status was pushed instead. */
  statusFromChildren?: { from: string; to: string };
}

export { isTaskEligibleForJiraSync } from "./syncEligibility";

/** The status change's extra argument: hours still to send for this issue (J-1), or nothing. */
const hoursFor = (byKey: Record<string, Record<string, unknown>>, key: string): [] | [Record<string, unknown>] =>
  byKey[key] ? [byKey[key]] : [];

/**
 * Move each open sub-task to its final status when the story reaches one: Done (Production when the sub-task's
 * workflow has no Done) for a Production or Done story, Closed for a Closed story. Each walks forward like the story.
 * Cancelled, Discoped, Closed and Done sub-tasks stay as they are.
 * @returns Sub-task key → the final status Jira confirmed.
 */
const moveSubtasksToFinal = async (
  credentials: JiraApiCredentials,
  parentKey: string,
  storyStatus: string,
  warnings: string[],
  /** J-1: hours Jira did not take as an edit, sent with each sub-task's status change. */
  fieldsByKey: Record<string, Record<string, unknown>> = {},
): Promise<Map<string, string>> => {
  const reached = new Map<string, string>();
  let targets: Map<string, string>;
  try {
    targets = await subtaskFinalTargets(credentials, parentKey, storyStatus, await readSubtasksForCheck(credentials, parentKey));
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : `Could not read the sub-tasks of ${parentKey}.`);
    return reached;
  }
  for (const [issueKey, goal] of targets) {
    try {
      const result = await pushPlannerStatusToJira(credentials, issueKey, goal, ...hoursFor(fieldsByKey, issueKey));
      if (result.warning) {
        warnings.push(`Subtask ${issueKey}: ${result.warning}`);
        continue;
      }
      if (isSameJiraStatus(result.toStatus ?? "", goal) || isSameJiraStatus(result.fromStatus, goal)) {
        reached.set(issueKey, goal);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : `Failed to move subtask to ${goal}`;
      warnings.push(`Subtask ${issueKey}: ${message}`);
    }
  }
  return reached;
};

/**
 * Refuse to push a story Jira gives to another squad: its new subtasks would carry this squad's Squad value, so their
 * hours would count on the wrong squad's Capacity and Delivery. Reads only the Squad field; skipped when this squad
 * has no Squad field set up.
 * @throws JiraApiError (409) naming the squad Jira gives the story to.
 */
export const refuseOtherSquadStory = async (
  credentials: JiraApiCredentials,
  squadConfig: Pick<SquadJiraConfig, "subtaskSquadFieldId" | "subtaskSquadOptionId">,
  parentIssueKey: string,
): Promise<void> => {
  const fieldId = squadRestFieldId(squadConfig.subtaskSquadFieldId ?? "");
  const ownOptionId = squadConfig.subtaskSquadOptionId?.trim() ?? "";
  if (!fieldId || !ownOptionId) return;
  const fields = await fetchIssueFields(credentials, parentIssueKey, [fieldId]);
  const otherSquad = otherSquadFromField(fields[fieldId], ownOptionId);
  if (otherSquad) {
    throw new JiraApiError(
      `${parentIssueKey} belongs to ${otherSquad} in Jira, so it was not pushed. ` +
        "Pull removes it from this board; if Jira is wrong, fix its Squad field there first.",
      409,
    );
  }
};

/**
 * Sync FE/BE/Android/IOS subtasks (create, or update when assignee / hours / summary changed),
 * then update parent story custom fields and status.
 * Stories without dev work are parent-only: subtasks are not touched and a 0 Development estimate is not written
 * (Testing estimate, QC Engineer, PM, branch and status still push — including 0 Testing hours).
 * When the story is pushed as Production or Done, every open subtask is moved to Done (Production when its workflow
 * has no Done); a Closed story closes them. Subtasks further along move the pushed status forward only when the planner status was not edited since the last sync.
 * @param task - Planner story to push.
 * @param squadConfig - Squad Jira config.
 * @returns Updated Jira meta plus warnings / errors for the summary.
 */
export const syncTaskToJira = async (
  task: Task,
  squadConfig: SquadJiraConfig,
  /** Squad and signed-in email, so the squad's own Jira site is used (not the first configured one). */
  scope?: { squadId?: string | null; email?: string },
  /** J-1: the shared hours rules and the hours typed in the Push dialog (issue key → field → hours). */
  hours?: { rules: JiraHoursRules; values?: TransitionHoursValues },
): Promise<SyncTaskToJiraResult> => {
  if (isDiscopedTaskStatus(task.status)) {
    throw new JiraApiError("Discoped stories are not synced to Jira", 400);
  }

  const parentIssueKey = parseJiraIssueKey(task.storyLink);
  if (!parentIssueKey) {
    throw new JiraApiError("Story link is not a valid Jira issue URL or key", 400);
  }

  const projectKey = squadConfig.projectKey.trim() || projectKeyFromIssueKey(parentIssueKey);
  if (!projectKey) {
    throw new JiraApiError("Configure a Jira project key in squad settings", 400);
  }

  const credentials = await requireJiraApiCredentials(scope?.squadId, scope?.email);
  await refuseOtherSquadStory(credentials, squadConfig, parentIssueKey);
  const children = await listParentSubtasks(credentials, parentIssueKey);
  const discovered = matchAllRoleSubtasksFromSummaries(children);
  const jiraMeta = mergeDiscoveredIntoJiraMeta(parentIssueKey, task, task.jira, discovered);

  const { mobileApps } = await readBoardSettings();
  const plan = buildSubtaskPlan(task, squadConfig, jiraMeta, mobileApps);
  const developmentHours =
    Math.max(0, task.feHours) +
    Math.max(0, task.beHours) +
    Math.max(0, task.androidHours ?? 0) +
    (task.needsIos ? Math.max(0, task.iosHours ?? 0) : 0);
  const parentPlan = buildParentIssuePlan(task, squadConfig, developmentHours);
  const assigneeErrors = subtaskPlanAssigneeErrors(task);
  const parentOnly = !taskHasJiraDevWork(task);

  const accountWarnings = await warningsForUnmappedPlannerNames(
    credentials,
    unmappedAssigneeNamesForSync(plan, parentPlan, squadConfig),
  );
  const warnings = [...subtaskPlanWarnings(plan, task), ...accountWarnings];
  const developmentEstimateFieldId = squadConfig.parentStoryFields.developmentEstimateHours;
  const syncErrors = [...assigneeErrors];

  const childStatusByKey = new Map(children.map((child) => [child.key, child.status]));
  const childSummaryByKey = new Map(children.map((child) => [child.key, child.summary]));
  const lastSyncedByKey = new Map(
    (task.jira?.parentIssueKey === parentIssueKey ? task.jira.subtasks : []).map((row) => [row.key, row]),
  );
  const subtasks: TaskJiraMeta["subtasks"] = [];
  for (const row of plan) {
    const existingKey = row.existingKey;
    if (
      existingKey &&
      isPlannedSubtaskUnchanged(row, lastSyncedByKey.get(existingKey), childSummaryByKey.get(existingKey))
    ) {
      const status = childStatusByKey.get(existingKey);
      subtasks.push({
        key: existingKey,
        role: row.role,
        assigneeName: row.assigneeName,
        hours: row.hours,
        ...(status ? { status } : {}),
      });
      continue;
    }


    const createPayload = {
      projectKey,
      parentIssueKey,
      issueTypeName: squadConfig.issueTypeSubTask || "Sub-task",
      summary: row.summary,
      jiraAccountId: row.jiraAccountId,
      hours: row.hours,
      squadFieldId: squadConfig.subtaskSquadFieldId,
      squadOptionId: squadConfig.subtaskSquadOptionId,
      developmentEstimateFieldId,
    };

    try {
      let key = row.existingKey;
      if (key) {
        try {
          await updateJiraSubtask(credentials, key, {
            summary: row.summary,
            jiraAccountId: row.jiraAccountId,
            hours: row.hours,
            developmentEstimateFieldId,
          });
        } catch (error) {
          if (error instanceof JiraApiError && (error.status === 404 || error.status === 403)) {
            warnings.push(`Subtask ${key} is missing or inaccessible — created a new one.`);
            key = await createJiraSubtask(credentials, createPayload);
          } else {
            throw error;
          }
        }
      } else {
        key = await createJiraSubtask(credentials, createPayload);
      }

      const status = childStatusByKey.get(key);
      subtasks.push({
        key,
        role: row.role,
        assigneeName: row.assigneeName,
        hours: row.hours,
        ...(status ? { status } : {}),
      });
    } catch (error) {
      const message =
        error instanceof JiraApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : "Failed to create/update subtask";
      syncErrors.push(
        `${ROLE_SUMMARY_LABEL_SAFE(row.role)} subtask "${row.summary}" for ${row.assigneeName}: ${message}`,
      );
    }
  }

  // Subtasks created in this push were not in the first listing, so read their statuses once more.
  const knownChildKeys = new Set(children.map((child) => child.key));
  const createdKeys = subtasks.map((row) => row.key).filter((key) => !knownChildKeys.has(key));
  const createdStatusByKey = new Map<string, string | undefined>();
  if (createdKeys.length > 0) {
    try {
      const refreshed = await listParentSubtasksFromIssue(credentials, parentIssueKey);
      for (const child of refreshed) createdStatusByKey.set(child.key, child.status);
    } catch {
      warnings.push(`Could not read the status of new subtasks on ${parentIssueKey} — pull from Jira to refresh.`);
    }
    for (const row of subtasks) {
      const status = createdStatusByKey.get(row.key);
      if (!row.status && status) row.status = status;
    }
  }

  const branchFieldId = squadConfig.parentStoryFields.branchName.trim();
  if (branchFieldId && parentPlan.branchName) {
    try {
      const existing = await getJiraIssueFieldValue(credentials, parentIssueKey, branchFieldId);
      parentPlan.branchName = branchNameToPush(existing, parentPlan.branchName);
    } catch {
      warnings.push(`Could not read the branch name on ${parentIssueKey} — left it unchanged.`);
      parentPlan.branchName = "";
    }
  }

  const parentFields = buildParentJiraFieldPayload(squadConfig, parentPlan, { omitZeroDevelopmentEstimate: parentOnly });
  if (Object.keys(parentFields).length > 0) {
    try {
      await updateJiraParentIssue(credentials, parentIssueKey, parentFields);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to update parent story fields";
      syncErrors.push(`Parent story ${parentIssueKey}: ${message}`);
    }
  }

  // J-1: the hours typed in the Push dialog, and the story's actual / review hours as the sum of its sub-tasks.
  let pendingHours: Record<string, Record<string, number>> = {};
  if (hours) {
    try {
      const applied = await applyTransitionHours(credentials, parentIssueKey, hours.values ?? {}, hours.rules, squadConfig);
      pendingHours = applied.pendingByIssue;
      warnings.push(...applied.warnings);
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : `Could not save the hours on ${parentIssueKey}.`);
    }
  }

  // A new subtask whose status could not be read blocks the subtask rule (conservative).
  const childStatuses = [
    ...children.map((child) => child.status),
    ...createdKeys.map((key) => createdStatusByKey.get(key)),
  ];
  // A status changed by hand in the planner wins; subtasks only move a status nobody edited since the last sync.
  const statusEditedInPlanner = listJiraPendingChanges(task).some((change) => change.field === "status");
  const childDrivenStatus = statusEditedInPlanner
    ? undefined
    : resolveParentStatusFromChildren(task.status, childStatuses).status;
  const statusToPush = childDrivenStatus ?? task.status;

  let statusSynced = false;
  let jiraStatusAfterPush: string | null = null;
  try {
    const statusResult = await pushPlannerStatusToJira(
      credentials,
      parentIssueKey,
      statusToPush,
      ...hoursFor(pendingHours, parentIssueKey),
    );
    if (statusResult.warning) {
      warnings.push(statusResult.warning);
      jiraStatusAfterPush = statusResult.toStatus || statusResult.fromStatus || null;
    } else {
      statusSynced = true;
      jiraStatusAfterPush = statusToPush;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to sync Jira status";
    syncErrors.push(`Status sync failed for ${parentIssueKey}: ${message}`);
  }

  // Parent-only push leaves Jira subtasks alone, so keep the ones we already know (with fresh statuses).
  let resultSubtasks = parentOnly
    ? jiraMeta.subtasks
        .filter((row) => knownChildKeys.has(row.key))
        .map((row) => {
          const status = childStatusByKey.get(row.key);
          return status ? { ...row, status } : row;
        })
    : subtasks;
  // Sub-tasks without a role tag are never pushed; they stay listed with Jira's current statuses.
  let otherSubtasks = otherSubtasksFromChildren(
    children,
    resultSubtasks.map((row) => row.key),
  );

  if (subtaskFinalCandidates(statusToPush)) {
    const reached = await moveSubtasksToFinal(credentials, parentIssueKey, statusToPush, warnings, pendingHours);
    if (reached.size > 0) {
      resultSubtasks = resultSubtasks.map((row) => (reached.has(row.key) ? { ...row, status: reached.get(row.key)! } : row));
      otherSubtasks = otherSubtasks.map((row) => (reached.has(row.key) ? { ...row, status: reached.get(row.key)! } : row));
    }
  }

  // A failed Jira call keeps the previous baseline so the story still shows "Needs push";
  // planner-side assignee errors (syncErrors seeded with them) repeat on every push and do not count.
  const previousSynced = task.jira?.syncedFields;
  const jiraCallFailed = syncErrors.length > assigneeErrors.length;
  const syncedFields =
    jiraCallFailed
      ? previousSynced
      : buildJiraSyncedFields(task, jiraStatusAfterPush ?? previousSynced?.status ?? statusToPush);

  return {
    jira: {
      parentIssueKey,
      lastPushedAt: new Date().toISOString(),
      lastPulledAt: task.jira?.lastPulledAt ?? null,
      subtasks: resultSubtasks,
      otherSubtasks,
      ...(syncedFields ? { syncedFields } : {}),
    },
    warnings,
    errors: syncErrors,
    statusSynced,
    ...(childDrivenStatus ? { statusFromChildren: { from: task.status, to: childDrivenStatus } } : {}),
  };
};

const ROLE_SUMMARY_LABEL_SAFE = (role: string): string => {
  if (role === "fe") return "FE";
  if (role === "be") return "BE";
  if (role === "android") return "Android";
  if (role === "ios") return "IOS";
  return role.toUpperCase();
};
