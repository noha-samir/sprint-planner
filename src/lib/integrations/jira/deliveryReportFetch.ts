/**
 * Load delivery report data from Jira: search issues, read changelogs and sprints, and fetch row details.
 */
import type { JiraApiCredentials } from "./credentials";
import { JiraApiError } from "./client";
import { jqlFieldRef, quoteJql } from "./jiraSearch";
import type { SquadJiraConfig } from "./types";
import { DEFAULT_REVIEW_ESTIMATE_PERCENT, type JiraHoursRules } from "@/lib/settings/jiraHoursRules";
import {
  assembleDeliveryReport,
  buildDeliverySearchJql,
  resolveDeliveryRange,
  sprintsOverlappingRange,
  summarizeDeliveryRecords,
  detailPatchFromIssue,
  isExcludedDeliveryTicket,
  excludedDeliveryTypeJql,
  type ChildEstimate,
  type DeliveryDetailPatch,
  type DeliveryHoursFieldIds,
  type DeliveryBoardSprint,
  type DeliveryIssueInput,
  type DeliveryMode,
  type DeliveryPreset,
  type DeliveryReport,
} from "./deliveryReport";
import { attachParentSnapshots, readIssueDetails } from "./deliveryFetch/issueDetails";
import { clearPeriodFlags, expandEpicChildren } from "./deliveryFetch/reportRows";
import { searchShells, squadRestFieldId, type IssueShell } from "./deliveryFetch/shells";
import { listProjectSprints } from "./deliveryFetch/sprints";

export interface DeliveryReportQuery {
  mode: DeliveryMode;
  preset: DeliveryPreset;
  from: string | null;
  to: string | null;
  now?: Date;
  /** List returns the search rows only. Details are loaded afterwards in small batches. */
  listOnly?: boolean;
  /** J-2: the shared actual hours fields and review share. Without it, actual hours stay empty. */
  hoursRules?: DeliveryHoursRules;
}

/** The part of the shared Jira hours settings the report uses. */
export type DeliveryHoursRules = Pick<JiraHoursRules, "fieldIds" | "reviewEstimatePercent">;

/**
 * Every hours field the report reads: the squad's estimate fields and the shared actual fields.
 * @param config - Squad Jira config (estimate field ids).
 * @param hoursRules - Shared Jira hours settings (actual field ids).
 */
const deliveryHoursFields = (config: SquadJiraConfig, hoursRules: DeliveryHoursRules | undefined): DeliveryHoursFieldIds => ({
  developmentEstimate: config.parentStoryFields.developmentEstimateHours.trim(),
  testingEstimate: config.parentStoryFields.testingEstimateHours.trim(),
  developmentActual: hoursRules?.fieldIds.developmentActual.trim() ?? "",
  testingActual: hoursRules?.fieldIds.testingActual.trim() ?? "",
  reviewTime: hoursRules?.fieldIds.reviewTime.trim() ?? "",
});

/**
 * Read the squad's Jira issues for the selected period and assemble the delivery report.
 * The planner database is not the source of the rows.
 * @param credentials - Signed-in Jira credentials.
 * @param config - Squad Jira project and Squad field.
 * @param query - Period mode and preset.
 */
export const loadDeliveryReport = async (
  credentials: JiraApiCredentials,
  config: SquadJiraConfig,
  query: DeliveryReportQuery,
): Promise<DeliveryReport> => {
  const projectKey = config.projectKey.trim().toUpperCase();
  const squadField = jqlFieldRef(config.subtaskSquadFieldId);
  const squadOptionId = config.subtaskSquadOptionId.trim();
  if (!/^[A-Z][A-Z0-9]+$/.test(projectKey) || !squadField || !squadOptionId) {
    throw new JiraApiError(
      "Set the Jira project, Squad field, and Squad option under People & Jira before opening Delivery.",
      400,
    );
  }
  const squadClause = `${squadField} = ${quoteJql(squadOptionId)}`;
  const squadFieldId = squadRestFieldId(config.subtaskSquadFieldId);
  const squadSearchGate = squadFieldId
    ? { fieldId: squadFieldId, optionId: squadOptionId, source: "squad-search" as const }
    : undefined;
  const hoursFields = deliveryHoursFields(config, query.hoursRules);
  const reviewEstimatePercent = query.hoursRules?.reviewEstimatePercent ?? DEFAULT_REVIEW_ESTIMATE_PERCENT;
  const excludedIssueTypes = config.excludedDeliveryIssueTypes ?? [];
  const warnings: string[] = [];
  let boardSprints: Array<DeliveryBoardSprint & { boardId: number }> = [];
  try {
    boardSprints = await listProjectSprints(credentials, projectKey);
  } catch {
    warnings.push("Jira sprints could not be listed. A ticket that only overlapped a sprint may be missing.");
  }
  const now = query.now ?? new Date();
  const range = resolveDeliveryRange(query.preset, now, query.from, query.to);
  if ("error" in range) {
    throw new JiraApiError(range.error, 400);
  }
  const sprintIds = sprintsOverlappingRange(boardSprints, range.from, range.to).map((sprint) => sprint.id);
  const jql = buildDeliverySearchJql({
    projectKey,
    squadClause,
    scope: "parent",
    from: range.from,
    to: range.to,
    sprintIds,
    excludedIssueTypes,
  });
  if (!jql) {
    throw new JiraApiError("The delivery search could not be built for this squad.", 400);
  }

  const subtaskJql = buildDeliverySearchJql({
    projectKey,
    squadClause,
    scope: "subtask",
    from: range.from,
    to: range.to,
    sprintIds,
    excludedIssueTypes,
  });
  const [primary, squadSubtasks] = await Promise.all([
    searchShells(
      credentials,
      jql,
      hoursFields,
      undefined,
      squadSearchGate,
      false,
      false,
      excludedIssueTypes,
    ),
    subtaskJql
      ? searchShells(
          credentials,
          subtaskJql,
          hoursFields,
          undefined,
          squadSearchGate,
          true,
          false,
          excludedIssueTypes,
        )
      : Promise.resolve({ shells: [] as IssueShell[], truncated: false }),
  ]);

  const byKey = new Map<string, IssueShell>();
  for (const shell of primary.shells) byKey.set(shell.key, shell);
  for (const shell of squadSubtasks.shells) {
    if (!byKey.has(shell.key)) byKey.set(shell.key, shell);
  }
  const squadChildGate = squadFieldId
    ? { fieldId: squadFieldId, optionId: squadOptionId, source: "parent-check" as const }
    : undefined;
  await expandEpicChildren(
    credentials,
    byKey,
    hoursFields,
    squadClause,
    squadChildGate,
    excludedIssueTypes,
  );

  const pendingIssue = (shell: IssueShell): DeliveryIssueInput => ({
    ...shell,
    changelog: [],
    activityAt: [],
    sprints: [],
    comment: null,
    squadCommitted: true,
    wasInSprint: false,
  });

  if (query.listOnly) {
    const issues = [...byKey.values()].map(pendingIssue);
    const listed = assembleDeliveryReport({
      mode: query.mode,
      from: range.from,
      to: range.to,
      issues,
      stillWorkingIssues: [],
      overlappingSprintIds: sprintIds,
      truncated: false,
      warnings,
      nowIso: now.toISOString(),
      trustSearchKeys: issues.map((issue) => issue.key),
      trustStillWorkingKeys: [],
      excludedIssueTypes,
    });
    const records = listed.records.map(clearPeriodFlags);
    const stillWorking = listed.stillWorking.map(clearPeriodFlags);
    const listedWarnings =
      records.length === 0 && stillWorking.length === 0
        ? [...warnings, "Jira returned no tickets for this squad. The Squad field on People & Jira is not matching these tickets."]
        : warnings;
    return {
      ...listed,
      warnings: listedWarnings,
      records,
      stillWorking,
      summary: summarizeDeliveryRecords(records, stillWorking.length),
      reviewEstimatePercent,
    };
  }

  let incomplete = 0;
  const loaded = await readIssueDetails(credentials, [...byKey.values()]);
  const issueFor = (shell: IssueShell): DeliveryIssueInput => {
    const loadedIssue = loaded.get(shell.key);
    if (loadedIssue) return loadedIssue;
    incomplete += 1;
    return pendingIssue(shell);
  };
  const issues = [...byKey.values()].map(issueFor);
  await attachParentSnapshots(credentials, issues);
  if (incomplete > 0) {
    warnings.push(`Details were incomplete for ${incomplete} issue${incomplete === 1 ? "" : "s"}. Their hours stay - where Jira did not respond.`);
  }

  const report = assembleDeliveryReport({
    mode: query.mode,
    from: range.from,
    to: range.to,
    issues,
    stillWorkingIssues: [],
    overlappingSprintIds: sprintIds,
    truncated: false,
    warnings,
    nowIso: now.toISOString(),
    excludedIssueTypes,
  });
  return { ...report, reviewEstimatePercent };
};

const DETAIL_BATCH_CAP = 40;

/**
 * Read outcome, state date, and sprints for a set of issues already listed.
 * @param credentials - Signed-in Jira credentials.
 * @param config - Squad Jira config, used for estimate fields.
 * @param keys - Issue keys, at most 40.
 * @param from - Range start.
 * @param to - Range end.
 * @param overlappingSprintIds - Sprints that overlap the range.
 * @param hoursRules - Shared actual hours fields (J-2); without it, actual hours stay empty.
 */
export const loadDeliveryDetails = async (
  credentials: JiraApiCredentials,
  config: SquadJiraConfig,
  keys: string[],
  from: string,
  to: string,
  overlappingSprintIds: number[] = [],
  hoursRules?: DeliveryHoursRules,
): Promise<DeliveryDetailPatch[]> => {
  const unique = [...new Set(keys.map((key) => key.trim().toUpperCase()).filter(Boolean))].slice(0, DETAIL_BATCH_CAP);
  if (unique.length === 0) return [];
  const hoursFields = deliveryHoursFields(config, hoursRules);
  const excludedIssueTypes = config.excludedDeliveryIssueTypes ?? [];
  const squadOptionId = config.subtaskSquadOptionId.trim();
  const squadField = jqlFieldRef(config.subtaskSquadFieldId);
  const squadFieldId = squadRestFieldId(config.subtaskSquadFieldId);
  const squadClause = squadField && squadOptionId ? `${squadField} = ${quoteJql(squadOptionId)}` : "";
  const squadChildGate = squadFieldId && squadOptionId
    ? { fieldId: squadFieldId, optionId: squadOptionId, source: "parent-check" as const }
    : undefined;
  const searched = await searchShells(
    credentials,
    `key in (${unique.join(", ")}) ORDER BY key ASC`,
    hoursFields,
    unique.length,
  );
  const nowIso = new Date().toISOString();
  const loaded = await readIssueDetails(credentials, searched.shells);
  const epicKeys = new Set(
    searched.shells.filter((shell) => shell.issueType.trim().toLowerCase() === "epic").map((shell) => shell.key.trim().toUpperCase()),
  );
  const family = new Map<string, ChildEstimate>();
  const remember = (shell: IssueShell) => {
    family.set(shell.key.trim().toUpperCase(), {
      key: shell.key,
      parentKey: shell.parentKey,
      development: shell.estimatedDevelopmentHours,
      testing: shell.estimatedTestingHours,
      developmentActual: shell.actualDevelopmentHours,
      testingActual: shell.actualTestingHours,
      review: shell.actualReviewHours,
    });
  };
  for (const shell of searched.shells) remember(shell);
  const directChildren = unique.length && squadClause
    ? await searchShells(
        credentials,
        `parent in (${unique.join(", ")}) AND ${squadClause} AND ${excludedDeliveryTypeJql(excludedIssueTypes)} ORDER BY key ASC`,
        hoursFields,
        undefined,
        squadChildGate,
        true,
        false,
        excludedIssueTypes,
      )
    : { shells: [] as IssueShell[], truncated: false };
  for (const shell of directChildren.shells) remember(shell);
  const storyKeys = directChildren.shells.filter((shell) => !shell.isSubtask).map((shell) => shell.key);
  if (storyKeys.length > 0 && squadClause) {
    const grandchildren = await searchShells(
      credentials,
      `parent in (${storyKeys.join(", ")}) AND ${squadClause} AND ${excludedDeliveryTypeJql(excludedIssueTypes)} ORDER BY key ASC`,
      hoursFields,
      undefined,
      squadChildGate,
      true,
      false,
      excludedIssueTypes,
    );
    for (const shell of grandchildren.shells) remember(shell);
  }
  const childStatuses = new Map<string, Array<{ status: string; issueType: string }>>();
  for (const child of directChildren.shells) {
    const parentKey = child.parentKey?.trim().toUpperCase() ?? "";
    if (!epicKeys.has(parentKey) || isExcludedDeliveryTicket(child.issueType, child.summary, child.status, excludedIssueTypes)) continue;
    const statuses = childStatuses.get(parentKey) ?? [];
    statuses.push({ status: child.status, issueType: child.issueType });
    childStatuses.set(parentKey, statuses);
  }
  const familyRows = [...family.values()];
  const detailed = searched.shells.map((shell) => loaded.get(shell.key) ?? {
    ...shell,
    changelog: [],
    activityAt: [],
    sprints: [],
    comment: null,
    squadCommitted: true,
    wasInSprint: false,
  });
  await attachParentSnapshots(credentials, detailed);
  return detailed.map((issue) => {
    return detailPatchFromIssue(
      issue,
      from,
      to,
      nowIso,
      new Set(overlappingSprintIds),
      childStatuses.get(issue.key.trim().toUpperCase()) ?? [],
      familyRows,
    );
  });
};
