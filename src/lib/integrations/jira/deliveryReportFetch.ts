import type { JiraApiCredentials } from "./credentials";
import { jiraAgileFetch, jiraFetch, JiraApiError } from "./client";
import { hoursFromJiraNumberField } from "./hours";
import { publicJiraErrorMessage } from "./jiraErrors";
import { jqlFieldRef, quoteJql, searchJqlIssues, type SearchJqlIssue } from "./jiraSearch";
import type { SquadJiraConfig } from "./types";
import {
  assembleDeliveryReport,
  buildDeliverySearchJql,
  changelogsByIssueId,
  resolveDeliveryRange,
  sprintsOverlappingRange,
  summarizeDeliveryRecords,
  statusEventsFromHistories,
  detailPatchFromIssue,
  isDeliverySubtask,
  isExcludedDeliveryTicket,
  excludedDeliveryTypeJql,
  type ChildEstimate,
  keepDeliverySquadIssue,
  type DeliveryDetailPatch,
  type DeliveryBoardSprint,
  type DeliveryChangelogItem,
  type DeliveryIssueInput,
  type DeliveryMode,
  type DeliveryPreset,
  type DeliveryRecord,
  type DeliveryReport,
  type DeliverySprintRef,
} from "./deliveryReport";

const SEARCH_PAGE = 100;
const DETAIL_CONCURRENCY = 8;
const CHANGELOG_BULK = 100;

type IssueShell = {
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

export interface DeliveryReportQuery {
  mode: DeliveryMode;
  preset: DeliveryPreset;
  from: string | null;
  to: string | null;
  now?: Date;
  /** List returns the search rows only. Details are loaded afterwards in small batches. */
  listOnly?: boolean;
}

/**
 * Run async work with a small concurrency cap so a long report does not open hundreds of Jira calls at once.
 * @param items - Work items.
 * @param limit - Maximum in flight.
 * @param worker - One item.
 */
const mapPool = async <T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const run = async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      const item = items[index];
      if (item === undefined) continue;
      results[index] = await worker(item);
    }
  };
  const workers = Math.min(Math.max(limit, 1), items.length);
  await Promise.all(Array.from({ length: workers }, () => run()));
  return results;
};

const readAgilePage = async <T>(
  credentials: JiraApiCredentials,
  path: string,
): Promise<{ values: T[]; isLast: boolean } | null> => {
  const response = await jiraAgileFetch(credentials, path);
  if (!response.ok) {
    await response.text().catch(() => "");
    return null;
  }
  const body = (await response.json()) as { values?: T[]; isLast?: boolean };
  return { values: body.values ?? [], isLast: body.isLast !== false };
};

/**
 * Sprints on this project's boards, including closed ones, so overlap uses Jira dates.
 * A board that does not support sprints is skipped.
 * @param credentials - Signed-in Jira credentials.
 * @param projectKey - Project key.
 */
const listProjectSprints = async (
  credentials: JiraApiCredentials,
  projectKey: string,
): Promise<Array<DeliveryBoardSprint & { boardId: number }>> => {
  const boards = await readAgilePage<{ id?: number }>(
    credentials,
    `/board?projectKeyOrId=${encodeURIComponent(projectKey)}&maxResults=50`,
  );
  const byId = new Map<number, DeliveryBoardSprint & { boardId: number }>();
  for (const board of boards?.values ?? []) {
    if (typeof board.id !== "number") continue;
    for (const state of ["active", "closed", "future"]) {
      let startAt = 0;
      for (let page = 0; page < 6; page += 1) {
        const loaded = await readAgilePage<{
          id?: number;
          name?: string;
          state?: string;
          startDate?: string;
          endDate?: string;
          completeDate?: string;
        }>(
          credentials,
          `/board/${board.id}/sprint?state=${state}&startAt=${startAt}&maxResults=50`,
        );
        if (!loaded) break;
        for (const sprint of loaded.values) {
          if (typeof sprint.id !== "number" || byId.has(sprint.id)) continue;
          const name = sprint.name?.trim();
          if (!name) continue;
          byId.set(sprint.id, {
            id: sprint.id,
            boardId: board.id,
            name,
            state: (sprint.state ?? state).toLowerCase(),
            startDate: sprint.startDate ?? null,
            endDate: sprint.endDate ?? sprint.completeDate ?? null,
          });
        }
        if (loaded.isLast || loaded.values.length < 50) break;
        startAt += loaded.values.length;
      }
    }
  }
  return [...byId.values()];
};

const readChangelog = async (
  credentials: JiraApiCredentials,
  issueKey: string,
): Promise<{ items: DeliveryChangelogItem[]; wasInSprint: boolean }> => {
  const histories: Array<{
    created?: string;
    items?: Array<{ field?: string; fromString?: string | null; toString?: string | null }>;
  }> = [];
  let startAt = 0;
  for (let page = 0; page < 8; page += 1) {
    const response = await jiraFetch(
      credentials,
      `/issue/${encodeURIComponent(issueKey)}/changelog?startAt=${startAt}&maxResults=100`,
    );
    if (!response.ok) {
      await response.text().catch(() => "");
      return statusEventsFromHistories(histories);
    }
    const body = (await response.json()) as {
      isLast?: boolean;
      values?: Array<{
        created?: string;
        items?: Array<{ field?: string; fromString?: string | null; toString?: string | null }>;
      }>;
    };
    const values = body.values ?? [];
    histories.push(...values);
    const total = typeof (body as { total?: unknown }).total === "number" ? (body as { total: number }).total : null;
    startAt += values.length;
    if (values.length === 0 || body.isLast === true || (total != null && startAt >= total)) break;
    if (values.length < 100) break;
  }
  return statusEventsFromHistories(histories);
};

/**
 * One changelog read for many issues. Returns null when this Jira site has no bulk endpoint.
 * @param credentials - Signed-in Jira credentials.
 * @param issueIds - Jira issue ids, at most {@link CHANGELOG_BULK}.
 */
const readChangelogsBulk = async (
  credentials: JiraApiCredentials,
  issueIds: string[],
): Promise<Map<string, { items: DeliveryChangelogItem[]; wasInSprint: boolean }> | null> => {
  if (issueIds.length === 0) return new Map();
  const merged = new Map<string, { items: DeliveryChangelogItem[]; wasInSprint: boolean }>();
  let nextPageToken: string | undefined;
  for (let page = 0; page < 10; page += 1) {
    const response = await jiraFetch(credentials, "/changelog/bulkfetch", {
      method: "POST",
      body: JSON.stringify({
        issueIdsOrKeys: issueIds,
        fieldIds: ["status"],
        maxResults: 1000,
        ...(nextPageToken ? { nextPageToken } : {}),
      }),
    });
    if (!response.ok) {
      await response.text().catch(() => "");
      return page === 0 ? null : merged;
    }
    const body = (await response.json()) as { nextPageToken?: string };
    const parsed = changelogsByIssueId(body);
    if (!parsed || (parsed.size === 0 && issueIds.length > 0)) return page === 0 ? null : merged;
    for (const [issueId, history] of parsed) {
      const existing = merged.get(issueId);
      if (!existing) {
        merged.set(issueId, history);
        continue;
      }
      existing.items.push(...history.items);
      existing.wasInSprint = existing.wasInSprint || history.wasInSprint;
    }
    nextPageToken = typeof body.nextPageToken === "string" && body.nextPageToken ? body.nextPageToken : undefined;
    if (!nextPageToken) break;
  }
  return merged;
};

const readSprints = async (credentials: JiraApiCredentials, issueKey: string): Promise<DeliverySprintRef[]> => {
  const response = await jiraAgileFetch(credentials, `/issue/${encodeURIComponent(issueKey)}`);
  if (!response.ok) {
    await response.text().catch(() => "");
    return [];
  }
  const body = (await response.json()) as {
    fields?: {
      sprint?: { id?: number; name?: string; state?: string; startDate?: string; endDate?: string } | null;
      closedSprints?: Array<{ id?: number; name?: string; state?: string; startDate?: string; endDate?: string }>;
    };
  };
  const rows = [
    ...(body.fields?.sprint ? [body.fields.sprint] : []),
    ...(body.fields?.closedSprints ?? []),
  ];
  const seen = new Set<string>();
  const sprints: DeliverySprintRef[] = [];
  for (const sprint of rows) {
    const name = sprint.name?.trim();
    if (!name) continue;
    const id = typeof sprint.id === "number" ? sprint.id : null;
    const key = id != null ? `id:${id}` : `name:${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    sprints.push({
      id,
      name,
      state: sprint.state?.trim().toLowerCase() || "closed",
      startDate: sprint.startDate ?? null,
      endDate: sprint.endDate ?? null,
    });
  }
  return sprints;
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
 * Copy parent status history onto each subtask. Parents already in this batch are reused.
 * Parents missing from the batch are read once, in key chunks, not one request per subtask.
 * @param credentials - Signed-in Jira credentials.
 * @param issues - Issues whose changelogs have already been read.
 */
const attachParentSnapshots = async (
  credentials: JiraApiCredentials,
  issues: DeliveryIssueInput[],
): Promise<void> => {
  const known = new Map(issues.map((issue) => [issue.key.trim().toUpperCase(), issue]));
  const missing = new Set<string>();
  for (const issue of issues) {
    if (!isDeliverySubtask(issue) || !issue.parentKey || issue.parentSnapshot !== undefined) continue;
    const parent = known.get(issue.parentKey.trim().toUpperCase());
    if (parent) {
      issue.parentSnapshot = { issueType: parent.issueType, status: parent.status, changelog: parent.changelog };
      continue;
    }
    missing.add(issue.parentKey.trim().toUpperCase());
  }
  if (missing.size === 0) return;
  const keys = [...missing];
  const shells: IssueShell[] = [];
  for (let index = 0; index < keys.length; index += 50) {
    const chunk = keys.slice(index, index + 50);
    const found = await searchShells(
      credentials,
      `key in (${chunk.join(", ")}) ORDER BY key ASC`,
      "",
      "",
      chunk.length,
      undefined,
      true,
      true,
    );
    shells.push(...found.shells);
  }
  const loaded = shells.length > 0 ? await readIssueDetails(credentials, shells, false) : new Map<string, DeliveryIssueInput>();
  const byKey = new Map([...loaded.entries()].map(([key, issue]) => [key.trim().toUpperCase(), issue]));
  for (const issue of issues) {
    if (!isDeliverySubtask(issue) || !issue.parentKey || issue.parentSnapshot !== undefined) continue;
    const parent = byKey.get(issue.parentKey.trim().toUpperCase());
    issue.parentSnapshot = parent
      ? { issueType: parent.issueType, status: parent.status, changelog: parent.changelog }
      : null;
  }
};

const issueFromParts = (
  shell: IssueShell,
  history: { items: DeliveryChangelogItem[]; wasInSprint: boolean },
  sprints: DeliverySprintRef[],
): DeliveryIssueInput => ({
  ...shell,
  ownWorklogSeconds: 0,
  subtasks: [],
  changelog: history.items,
  activityAt: history.items.map((item) => item.created),
  sprints,
  comment: null,
  squadCommitted: true,
  wasInSprint: history.wasInSprint || sprints.length > 0,
});

/**
 * Changelog in one bulk call when Jira allows it, then sprint lists in parallel.
 * Worklogs and comments stay unread: the page shows estimates, outcome, and sprints.
 * @param credentials - Signed-in Jira credentials.
 * @param shells - Issues already found by search.
 */
const readIssueDetails = async (
  credentials: JiraApiCredentials,
  shells: IssueShell[],
  readSprintLists = true,
): Promise<Map<string, DeliveryIssueInput>> => {
  const byKey = new Map<string, DeliveryIssueInput>();
  if (shells.length === 0) return byKey;
  const ids = shells.flatMap((shell) => (shell.issueId ? [shell.issueId] : []));
  const historyByKey = new Map<string, { items: DeliveryChangelogItem[]; wasInSprint: boolean }>();
  let bulkOk = ids.length === shells.length && ids.length > 0;
  if (bulkOk) {
    const keyById = new Map(shells.flatMap((shell) => (shell.issueId ? [[shell.issueId, shell.key] as const] : [])));
    for (let index = 0; index < ids.length; index += CHANGELOG_BULK) {
      const bulk = await readChangelogsBulk(credentials, ids.slice(index, index + CHANGELOG_BULK));
      if (!bulk) {
        bulkOk = false;
        historyByKey.clear();
        break;
      }
      for (const [issueId, history] of bulk) {
        const key = keyById.get(issueId);
        if (!key) continue;
        const existing = historyByKey.get(key);
        if (!existing) {
          historyByKey.set(key, history);
          continue;
        }
        existing.items.push(...history.items);
        existing.wasInSprint = existing.wasInSprint || history.wasInSprint;
      }
    }
  }
  const missing = bulkOk ? shells.filter((shell) => !historyByKey.has(shell.key)) : shells;
  if (missing.length > 0) {
    const individual = await mapPool(missing, DETAIL_CONCURRENCY, async (shell) => ({
      key: shell.key,
      history: await readChangelog(credentials, shell.key),
    }));
    for (const row of individual) historyByKey.set(row.key, row.history);
  }
  const sprints = readSprintLists
    ? await mapPool(shells, DETAIL_CONCURRENCY, async (shell) => ({
        key: shell.key,
        sprints: await readSprints(credentials, shell.key),
      }))
    : [];
  const sprintByKey = new Map(sprints.map((row) => [row.key, row.sprints]));
  for (const shell of shells) {
    byKey.set(
      shell.key,
      issueFromParts(
        shell,
        historyByKey.get(shell.key) ?? { items: [], wasInSprint: false },
        sprintByKey.get(shell.key) ?? [],
      ),
    );
  }
  return byKey;
};

/**
 * REST field id for the Squad custom field. JQL uses cf[n]; search fields need customfield_n.
 * @param raw - Value stored on the squad config.
 */
const squadRestFieldId = (raw: string): string | null => {
  const trimmed = raw.trim();
  const custom = trimmed.match(/^customfield_(\d+)$/i);
  if (custom) return `customfield_${custom[1]}`;
  if (/^\d+$/.test(trimmed)) return `customfield_${trimmed}`;
  const clause = trimmed.match(/^cf\[(\d+)\]$/i);
  if (clause) return `customfield_${clause[1]}`;
  return null;
};

const searchShells = async (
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

/**
 * List rows do not know worked or released until the detail batches return.
 * @param record - Row built from the search hit.
 */
const clearPeriodFlags = (record: DeliveryRecord): DeliveryRecord => ({
  ...record,
  workedInPeriod: null,
  releasedInPeriod: null,
  completedInPeriod: null,
  createdInPeriod: null,
  completedNotReleased: null,
  inProgressAtPeriodEnd: null,
  children: record.children.map((child) => ({
    ...child,
    workedInPeriod: null,
    releasedInPeriod: null,
  })),
});

/**
 * Direct children of epics already in this search. One batched parent query per chunk, not one call per epic.
 * Children keep their own status, dates, and hours. The epic itself is not a report row.
 * @param credentials - Signed-in Jira credentials.
 * @param known - Issues already found. Children are added here.
 * @param developmentFieldId - Development estimate field.
 * @param testingFieldId - Testing estimate field.
 * @param squadClause - Squad JQL, so another squad's children are not pulled in.
 * @param squadGate - Drops a child whose Squad field is empty or a different squad.
 */
const expandEpicChildren = async (
  credentials: JiraApiCredentials,
  known: Map<string, IssueShell>,
  developmentFieldId: string,
  testingFieldId: string,
  squadClause: string,
  squadGate: { fieldId: string; optionId: string; source: "squad-search" | "parent-check" } | undefined,
  excludedIssueTypes: readonly string[],
): Promise<void> => {
  const expanded = new Set<string>();
  for (let depth = 0; depth < 3; depth += 1) {
    const epicKeys = [...known.values()]
      .filter((shell) => shell.issueType.trim().toLowerCase() === "epic" && !expanded.has(shell.key))
      .map((shell) => shell.key);
    if (epicKeys.length === 0) return;
    for (const key of epicKeys) expanded.add(key);
    for (let index = 0; index < epicKeys.length; index += 40) {
      const chunk = epicKeys.slice(index, index + 40);
      const found = await searchShells(
        credentials,
        `parent in (${chunk.join(", ")}) AND ${squadClause} AND issuetype not in subTaskIssueTypes() AND ${excludedDeliveryTypeJql(excludedIssueTypes)} ORDER BY key ASC`,
        developmentFieldId,
        testingFieldId,
        undefined,
        squadGate,
        false,
        false,
        excludedIssueTypes,
      );
      for (const shell of found.shells) {
        if (!known.has(shell.key)) known.set(shell.key, shell);
      }
    }
  }
};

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
  const developmentFieldId = config.parentStoryFields.developmentEstimateHours.trim();
  const testingFieldId = config.parentStoryFields.testingEstimateHours.trim();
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
      developmentFieldId,
      testingFieldId,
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
          developmentFieldId,
          testingFieldId,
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
    developmentFieldId,
    testingFieldId,
    squadClause,
    squadChildGate,
    excludedIssueTypes,
  );

  const pendingIssue = (shell: IssueShell): DeliveryIssueInput => ({
    ...shell,
    ownWorklogSeconds: 0,
    subtasks: [],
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

  return assembleDeliveryReport({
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
};

const DETAIL_BATCH_CAP = 40;

/**
 * Read outcome, state date, and sprints for a set of issues already listed.
 * @param credentials - Signed-in Jira credentials.
 * @param config - Squad Jira config, used for estimate fields.
 * @param keys - Issue keys, at most 40.
 * @param from - Range start.
 * @param to - Range end.
 */
export const loadDeliveryDetails = async (
  credentials: JiraApiCredentials,
  config: SquadJiraConfig,
  keys: string[],
  from: string,
  to: string,
  overlappingSprintIds: number[] = [],
): Promise<DeliveryDetailPatch[]> => {
  const unique = [...new Set(keys.map((key) => key.trim().toUpperCase()).filter(Boolean))].slice(0, DETAIL_BATCH_CAP);
  if (unique.length === 0) return [];
  const developmentFieldId = config.parentStoryFields.developmentEstimateHours.trim();
  const testingFieldId = config.parentStoryFields.testingEstimateHours.trim();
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
    developmentFieldId,
    testingFieldId,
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
    });
  };
  for (const shell of searched.shells) remember(shell);
  const directChildren = unique.length && squadClause
    ? await searchShells(
        credentials,
        `parent in (${unique.join(", ")}) AND ${squadClause} AND ${excludedDeliveryTypeJql(excludedIssueTypes)} ORDER BY key ASC`,
        developmentFieldId,
        testingFieldId,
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
      developmentFieldId,
      testingFieldId,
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
    ownWorklogSeconds: 0,
    subtasks: [],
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
