/**
 * Pure delivery-report rules. Jira I/O lives in deliveryReportFetch.ts.
 * Hours come from worklogs passed in. Missing worklogs stay null, never zero.
 */

export const DELIVERY_HOURS_NOTE =
  "Actual hours are all Jira worklogs on that record. Estimated hours are the Development and Testing estimate fields. No worklog is -, not zero.";

export const DELIVERY_ESTIMATE_NOTE =
  "Estimated hours are the Development and Testing estimate fields. Dev is the development estimate. Test is the testing estimate. Total is those two added. An empty field is -, not zero. Logged worklogs stay hidden.";

export const DELIVERY_DURATION_NOTE = "Durations are calendar days, not engineering hours.";

export const DELIVERY_RELEASE_NOTE =
  "Released means the parent story is Production, Done, or Released. Subtask status is ignored. An Epic is partial when some of its stories are released and some are not.";

export const DELIVERY_BACKLOG_NOTE =
  "Backlog is Backlog or To Do that the squad already put in a sprint, including tickets that later went back to backlog. Product backlog that never entered a sprint is left out.";

export type DeliveryMode = "worked" | "released";

/** How the ticket finished inside the selected dates. Still working is a separate list. */
export type DeliveryOutcome =
  | "shipped"
  | "blocked"
  | "cancelled"
  | "returned-to-backlog"
  | "completed-not-released"
  | "still-working";

/** Shipped tickets only. One sprint is on time. Two or more is carried over. */
export type DeliveryScheduleMark = "on-time" | "carried-over";

/** Statuses that close a ticket for the dated report. The last change inside the dates wins. */
export const DELIVERY_OUTCOME_STATUSES = [
  "Production",
  "Done",
  "Released",
  "Blocked",
  "Cancelled",
  "Discoped",
  "Backlog",
  "To Do",
  "Ready for Production",
  "STAGING",
] as const;

export type DeliveryPreset = "last-month" | "last-3-months" | "last-6-months" | "last-year" | "custom";

export type DeliveryStatus =
  | "fully-released"
  | "partially-released"
  | "completed-not-released"
  | "in-progress"
  | "backlog"
  | "no-status"
  | "other"
  | "blocked"
  | "cancelled";

export type ReleaseStatus = "fully-released" | "partially-released" | "not-released";

export type WorklogBucket = "development" | "testing" | "other";

export type ReleaseDateSource = "changelog" | "status-category";

export interface DeliverySprintRef {
  id: number | null;
  name: string;
  state: string;
  startDate: string | null;
  endDate: string | null;
}

export interface DeliveryBoardSprint {
  id: number;
  name: string;
  state: string;
  startDate: string | null;
  endDate: string | null;
}

export interface DeliverySubtaskRef {
  key: string;
  summary: string;
  bucket: WorklogBucket;
  seconds: number;
}

export interface DeliveryChangelogItem {
  created: string;
  toStatus: string | null;
  fromStatus?: string | null;
}

type ChangelogHistory = {
  created?: string | number;
  items?: Array<{ field?: string; fromString?: string | null; toString?: string | null }>;
};

/**
 * Jira sends a changelog time as an ISO string or as unix seconds. Both become an ISO string.
 * @param value - `created` from a changelog history.
 */
export const changelogInstant = (value: unknown): string | null => {
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value < 1_000_000_000_000 ? value * 1000 : value;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) return changelogInstant(Number(trimmed));
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
};

/**
 * Status changes and sprint touches from one issue's changelog histories.
 * @param histories - Jira changelog history rows.
 */
export const statusEventsFromHistories = (
  histories: ChangelogHistory[],
): { items: DeliveryChangelogItem[]; wasInSprint: boolean } => {
  const items: DeliveryChangelogItem[] = [];
  let wasInSprint = false;
  for (const history of histories) {
    const created = changelogInstant(history.created);
    if (!created) continue;
    for (const change of history.items ?? []) {
      const field = change.field?.trim().toLowerCase();
      if (field === "sprint" && (change.fromString?.trim() || change.toString?.trim())) wasInSprint = true;
      if (field !== "status") continue;
      items.push({ created, toStatus: change.toString ?? null, fromStatus: change.fromString ?? null });
    }
  }
  return { items, wasInSprint };
};

/**
 * Group a bulk changelog response by Jira issue id.
 * Returns null when the body is not a bulk changelog payload.
 * @param body - JSON from POST /changelog/bulkfetch.
 */
export const changelogsByIssueId = (
  body: unknown,
): Map<string, { items: DeliveryChangelogItem[]; wasInSprint: boolean }> | null => {
  if (!body || typeof body !== "object" || !Array.isArray((body as { issueChangeLogs?: unknown }).issueChangeLogs)) {
    return null;
  }
  const grouped = new Map<string, { items: DeliveryChangelogItem[]; wasInSprint: boolean }>();
  for (const row of (body as { issueChangeLogs: Array<{ issueId?: unknown; changeHistories?: ChangelogHistory[] }> }).issueChangeLogs) {
    const issueId = typeof row.issueId === "string" || typeof row.issueId === "number" ? String(row.issueId) : "";
    if (!issueId) continue;
    const parsed = statusEventsFromHistories(row.changeHistories ?? []);
    const existing = grouped.get(issueId);
    if (!existing) {
      grouped.set(issueId, parsed);
      continue;
    }
    existing.items.push(...parsed.items);
    existing.wasInSprint = existing.wasInSprint || parsed.wasInSprint;
  }
  return grouped;
};

export interface DeliveryIssueInput {
  key: string;
  summary: string;
  issueType: string;
  status: string;
  statusCategoryChangeDate: string | null;
  parentKey: string | null;
  parentType: string | null;
  parentSummary: string | null;
  estimatedDevelopmentHours: number | null;
  estimatedTestingHours: number | null;
  /** Worklogs logged on this issue itself. They count as other actual hours. */
  ownWorklogSeconds: number;
  subtasks: DeliverySubtaskRef[];
  changelog: DeliveryChangelogItem[];
  /** Changelog and worklog timestamps used to decide whether work happened in the period. */
  activityAt: string[];
  sprints: DeliverySprintRef[];
  comment: string | null;
  /** Search already proved this ticket entered a sprint or engineering. List rows do not have that history loaded yet. */
  squadCommitted?: boolean;
  /** Sprint field was set or cleared on the changelog. */
  wasInSprint?: boolean;
  /** This row is a Jira subtask. */
  isSubtask?: boolean;
  /** Jira created timestamp, when the search returned it. */
  created?: string | null;
  /**
   * Parent status history for a subtask. Null when the parent was looked up and Jira did not return it.
   * Undefined when the lookup has not run.
   */
  parentSnapshot?: DeliveryParentSnapshot | null;
}

/** Parent issue history used to decide whether a subtask is on production. */
export interface DeliveryParentSnapshot {
  issueType: string | null;
  status: string | null;
  changelog: DeliveryChangelogItem[];
}

/** Independent activity flags for one issue inside one reporting period. */
export interface DeliveryActivityFlags {
  workedInPeriod: boolean;
  completedInPeriod: boolean;
  releasedInPeriod: boolean;
  createdInPeriod: boolean;
  completedNotReleased: boolean;
  inProgressAtPeriodEnd: boolean;
}

export interface DeliveryChildRecord {
  key: string;
  name: string;
  issueType: string;
  jiraStatus: string;
  deliveryStatus: DeliveryStatus;
  releaseStatus: ReleaseStatus;
  matchedPeriod: boolean;
  workedInPeriod: boolean | null;
  releasedInPeriod: boolean | null;
  releaseDate: string | null;
  estimatedDevelopmentHours: number | null;
  estimatedTestingHours: number | null;
  actualDevelopmentHours: number | null;
  actualTestingHours: number | null;
  actualOtherHours: number | null;
  totalActualHours: number | null;
  sprintCount: number;
  sprintNames: string[];
  subtasks: Array<{ key: string; summary: string; bucket: WorklogBucket }>;
  releaseNotes: string | null;
  blockerDetails: string | null;
  cancellationReason: string | null;
}

export interface DeliveryRecord {
  key: string;
  name: string;
  recordType: string;
  parentEpicKey: string | null;
  parentEpicName: string | null;
  /** Direct parent key, used so a child row is not added again when its parent row is on screen. */
  parentKey: string | null;
  deliveryStatus: DeliveryStatus;
  releaseStatus: ReleaseStatus;
  workedInPeriod: boolean | null;
  releasedInPeriod: boolean | null;
  completedInPeriod: boolean | null;
  createdInPeriod: boolean | null;
  completedNotReleased: boolean | null;
  inProgressAtPeriodEnd: boolean | null;
  jiraStatus: string;
  developmentStart: string | null;
  developmentEnd: string | null;
  developmentDurationDays: number | null;
  estimatedDevelopmentHours: number | null;
  testingStart: string | null;
  testingEnd: string | null;
  testingDurationDays: number | null;
  estimatedTestingHours: number | null;
  actualDevelopmentHours: number | null;
  actualTestingHours: number | null;
  actualOtherHours: number | null;
  totalActualHours: number | null;
  sprintCount: number;
  sprintNames: string[];
  sprintStarted: string | null;
  sprintCompleted: string | null;
  carriedOver: boolean;
  /** Final state reached inside the dates. Null until Jira details have been read. */
  outcome: DeliveryOutcome | null;
  /** When that state was reached. Null for a ticket that is still working. */
  outcomeAt: string | null;
  /** On time or carried over. Set only when the ticket shipped. */
  scheduleMark: DeliveryScheduleMark | null;
  /** Fully, partially, or not on production. Partial is only possible for an epic. */
  productionRollout: ProductionRollout | null;
  productionReleaseDate: string | null;
  productionReleaseCompletionDate: string | null;
  releaseDateSource: ReleaseDateSource | null;
  lifecycleDurationDays: number | null;
  blockedDurationDays: number | null;
  releaseNotes: string | null;
  blockerDetails: string | null;
  cancellationReason: string | null;
  cancellationDate: string | null;
  notes: string | null;
  children: DeliveryChildRecord[];
}

export interface DeliverySummary {
  recordCount: number;
  fullyReleased: number;
  partiallyReleased: number;
  completedNotReleased: number;
  inProgress: number;
  backlog: number;
  noStatus: number;
  otherStatus: number;
  blocked: number;
  cancelled: number;
  notReleased: number;
  workedInPeriod: number;
  releasedInPeriod: number;
  completedInPeriod: number;
  inProgressAtPeriodEnd: number;
  shipped: number;
  onTime: number;
  carriedOverCount: number;
  returnedToBacklog: number;
  stillWorking: number;
  totalEstimatedDevelopmentHours: number | null;
  totalEstimatedTestingHours: number | null;
  totalActualDevelopmentHours: number | null;
  totalActualTestingHours: number | null;
  totalActualOtherHours: number | null;
  totalActualEngineeringHours: number | null;
  averageDevelopmentDurationDays: number | null;
  averageTestingDurationDays: number | null;
  averageLifecycleDurationDays: number | null;
  sprintCount: number;
}

export interface DeliveryReport {
  mode: DeliveryMode;
  from: string;
  to: string;
  /** Jira site used to open a ticket. Absent until the list response returns it. */
  siteUrl?: string;
  truncated: boolean;
  warnings: string[];
  records: DeliveryRecord[];
  /** Sprint ids that overlap the reporting dates. Detail reads use these for the worked flag. */
  overlappingSprintIds: number[];
  /** Tickets still in an engineering status at the end of the dates. */
  stillWorking: DeliveryRecord[];
  summary: DeliverySummary;
}

const RELEASED_STATUSES = new Set(["production", "done", "released"]);
const CANCELLED_STATUSES = new Set(["cancelled", "canceled", "discoped"]);
const COMPLETED_UNRELEASED = new Set(["ready for production", "staging"]);
const BACKLOG_STATUSES = new Set(["to do", "todo", "backlog"]);
const PRODUCT_TEAM_STATUSES = new Set([
  "in design",
  "initial design",
  "final design",
  "product backlog",
  "new",
  "draft",
  "inbox",
  "open",
  "ready for design",
  "in discovery",
  "discovery",
  "problem discovery",
  "story writing",
  "design",
  "design review",
  "product review",
  "ready for product",
  "specification",
]);
const KNOWN_IN_PROGRESS = new Set([
  "in progress",
  "ready for development",
  "ready for review",
  "initial review",
  "final review",
  "ready for testing",
  "testing",
  "pending bug fixes",
  "uat",
]);

/** Statuses that mean the squad has already taken the ticket out of the product backlog. */
export const SQUAD_DELIVERY_HISTORY_STATUSES = [
  "Ready for Development",
  "In Progress",
  "Blocked",
  "Ready for Review",
  "Initial Review",
  "Final Review",
  "Ready for Testing",
  "Testing",
  "Pending Bug Fixes",
  "UAT",
  "STAGING",
  "Ready for Production",
  "Production",
  "Done",
  "Released",
] as const;

const ENGINEERING_HISTORY_STATUSES = new Set<string>(
  SQUAD_DELIVERY_HISTORY_STATUSES.map((status) => status.toLowerCase()),
);

export const SPRINT_HISTORY_CAP = 30;

const DEV_START = new Set(["in progress"]);
const DEV_END = new Set([
  "ready for review",
  "initial review",
  "final review",
  "ready for testing",
  "testing",
  "pending bug fixes",
]);
const TEST_START = new Set(["ready for testing", "testing", "pending bug fixes"]);
const TEST_END = new Set([
  "uat",
  "staging",
  "ready for production",
  "production",
  "done",
  "released",
]);

const DAY_MS = 86_400_000;

/**
 * Product-team statuses are left out of the delivery list. Backlog and To Do stay.
 * @param status - Parent ticket status.
 */
export const isProductTeamStatus = (status: string | null | undefined): boolean =>
  PRODUCT_TEAM_STATUSES.has(normalizeStatus(status));

/**
 * Normalize a Jira status name for comparisons.
 * @param status - Status label from Jira.
 * @returns Lower-case trimmed status, or an empty string.
 */
export const normalizeStatus = (status: string | null | undefined): string => status?.trim().toLowerCase() ?? "";

/**
 * Parent story is shipped when Jira says Production, Done, or Released.
 * Subtask status is not an input.
 * @param status - Parent issue status.
 */
export const isParentReleasedStatus = (status: string | null | undefined): boolean =>
  RELEASED_STATUSES.has(normalizeStatus(status));

/**
 * Delivery status of one parent story or task. Never partial.
 * @param status - Parent issue status.
 */
export const deliveryStatusForParent = (status: string | null | undefined): DeliveryStatus => {
  const value = normalizeStatus(status);
  if (!value) return "no-status";
  if (RELEASED_STATUSES.has(value)) return "fully-released";
  if (value === "blocked") return "blocked";
  if (CANCELLED_STATUSES.has(value)) return "cancelled";
  if (COMPLETED_UNRELEASED.has(value)) return "completed-not-released";
  if (BACKLOG_STATUSES.has(value)) return "backlog";
  if (KNOWN_IN_PROGRESS.has(value)) return "in-progress";
  return "other";
};

/**
 * Backlog or To Do that has never been in a sprint and never moved through engineering.
 * That is the product backlog, and it does not belong in the delivery list.
 * @param issue - Parent issue, with sprint evidence when Jira has been read.
 */
export const isUntouchedProductBacklog = (
  issue: Pick<DeliveryIssueInput, "status" | "sprints" | "changelog"> &
    Pick<DeliveryIssueInput, "squadCommitted" | "wasInSprint">,
): boolean => {
  if (deliveryStatusForParent(issue.status) !== "backlog") return false;
  if (issue.squadCommitted || issue.wasInSprint) return false;
  if (issue.sprints.length > 0) return false;
  return !issue.changelog.some((item) => ENGINEERING_HISTORY_STATUSES.has(normalizeStatus(item.toStatus)));
};

/**
 * Release status of one parent story. Partial is reserved for Epics.
 * @param status - Parent issue status.
 */
export const releaseStatusForParent = (status: string | null | undefined): ReleaseStatus =>
  isParentReleasedStatus(status) ? "fully-released" : "not-released";

/**
 * Final state for a Jira status name.
 * In-progress statuses and anything unrecognised return null.
 * @param status - Status label from Jira.
 */
export const outcomeForStatus = (status: string | null | undefined): Exclude<DeliveryOutcome, "still-working"> | null => {
  const value = normalizeStatus(status);
  if (!value) return null;
  if (RELEASED_STATUSES.has(value)) return "shipped";
  if (value === "blocked") return "blocked";
  if (CANCELLED_STATUSES.has(value)) return "cancelled";
  if (BACKLOG_STATUSES.has(value)) return "returned-to-backlog";
  if (COMPLETED_UNRELEASED.has(value)) return "completed-not-released";
  return null;
};

const sprintOverlapsPeriod = (
  issue: Pick<DeliveryIssueInput, "sprints">,
  from: string,
  to: string,
  overlappingSprintIds: ReadonlySet<number>,
): boolean =>
  issue.sprints.some(
    (sprint) =>
      (sprint.id != null && overlappingSprintIds.has(sprint.id)) ||
      sprintWindowOverlaps(sprint.startDate, sprint.endDate, from, to),
  );

/**
 * The ticket's place in this date range.
 * The last status change inside the dates decides a final state.
 * A later move back to in-progress is still working, not dropped.
 * With no status change in the dates, still working needs a sprint that overlaps the dates.
 * @param issue - Ticket, with changelog and sprints when Jira has been read.
 * @param from - Range start.
 * @param to - Range end.
 * @param overlappingSprintIds - Sprint ids that overlap the range.
 */
export const classifyDeliveryIssue = (
  issue: DeliveryIssueInput,
  from: string,
  to: string,
  overlappingSprintIds: ReadonlySet<number>,
): { outcome: DeliveryOutcome; outcomeAt: string | null } | null => {
  if (outcomeForStatus(issue.status) === "shipped" && instantInRange(issue.statusCategoryChangeDate, from, to)) {
    return { outcome: "shipped", outcomeAt: issue.statusCategoryChangeDate };
  }
  const events = issue.changelog
    .filter((item) => item.toStatus && item.created && instantInRange(item.created, from, to))
    .slice()
    .sort((left, right) => Date.parse(left.created) - Date.parse(right.created));
  const last = events[events.length - 1];
  if (last?.toStatus) {
    const outcome = outcomeForStatus(last.toStatus);
    if (outcome === "returned-to-backlog" && isUntouchedProductBacklog(issue)) return null;
    if (outcome) return { outcome, outcomeAt: last.created };
    if (!isProductTeamStatus(last.toStatus) && !isProductTeamStatus(issue.status)) {
      return { outcome: "still-working", outcomeAt: null };
    }
    return null;
  }
  const currentOutcome = outcomeForStatus(issue.status);
  if (currentOutcome && instantInRange(issue.statusCategoryChangeDate, from, to)) {
    if (currentOutcome === "returned-to-backlog" && isUntouchedProductBacklog(issue)) return null;
    return { outcome: currentOutcome, outcomeAt: issue.statusCategoryChangeDate };
  }
  if (sprintOverlapsPeriod(issue, from, to, overlappingSprintIds) && outcomeForStatus(issue.status) == null && !isProductTeamStatus(issue.status)) {
    return { outcome: "still-working", outcomeAt: null };
  }
  return null;
};

/**
 * On time when a shipped ticket used one sprint. Carried over when it used more.
 * @param outcome - Classified state.
 * @param sprintCount - Sprints Jira has on the ticket.
 */
export const scheduleMarkFor = (outcome: DeliveryOutcome | null, sprintCount: number): DeliveryScheduleMark | null => {
  if (outcome !== "shipped") return null;
  if (sprintCount === 1) return "on-time";
  if (sprintCount > 1) return "carried-over";
  return null;
};

/**
 * Classify a subtask summary into a worklog bucket.
 * Planner dev subtasks start with [FE], [BE], [Android], or [IOS]. A QC subtask starts with [QC] or QC.
 * Anything else, including the parent story itself, is other.
 * @param summary - Jira subtask summary.
 */
export const worklogBucketForSubtaskSummary = (summary: string): WorklogBucket => {
  const trimmed = summary.trim();
  if (/^\[\s*(fe|be|android|ios)\s*\]/i.test(trimmed)) return "development";
  if (/^\[\s*qc\s*\]/i.test(trimmed) || /^qc\b/i.test(trimmed)) return "testing";
  return "other";
};

/**
 * Report order for issue types. Anything else sorts after these.
 * Epic, Story, Technical Task, Task, Sub-task, Bug, Production Bug.
 * @param issueType - Jira issue type or the report label.
 */
export const deliveryTypeRank = (issueType: string | null | undefined): number => {
  const value = (issueType ?? "").trim().toLowerCase();
  const order = ["epic", "story", "technical task", "task", "sub-task", "bug", "production bug"];
  const normalized = value === "subtask" ? "sub-task" : value;
  const index = order.indexOf(normalized);
  return index === -1 ? order.length : index;
};

/**
 * Epic first, then Story, Technical Task, Task, Sub-task, Bug, and Production Bug. Same type stays in ticket order.
 * @param left - One report row.
 * @param right - The other report row.
 */
export const compareDeliveryRecords = (left: Pick<DeliveryRecord, "recordType" | "key">, right: Pick<DeliveryRecord, "recordType" | "key">): number => {
  const byType = deliveryTypeRank(left.recordType) - deliveryTypeRank(right.recordType);
  if (byType !== 0) return byType;
  return left.key.localeCompare(right.key);
};

/**
 * On production first, then partial, then not on production. A missing value sorts last.
 * @param rollout - On-production result for the row.
 */
export const productionRolloutRank = (rollout: ProductionRollout | null | undefined): number => {
  if (rollout === "fully") return 0;
  if (rollout === "partially") return 1;
  if (rollout === "not-on-production") return 2;
  return 3;
};

/**
 * Default list order: newest release date, then on production, then status, then type. Tickets with no release date stay last.
 * @param left - One report row.
 * @param right - The other report row.
 * @param newestFirst - When false, the date runs oldest first and the other keys stay in the same order.
 */
export const compareDeliveryList = (
  left: Pick<DeliveryRecord, "productionReleaseDate" | "productionRollout" | "jiraStatus" | "recordType" | "key">,
  right: Pick<DeliveryRecord, "productionReleaseDate" | "productionRollout" | "jiraStatus" | "recordType" | "key">,
  newestFirst = true,
): number => {
  const a = left.productionReleaseDate ?? "";
  const b = right.productionReleaseDate ?? "";
  if (!a && b) return 1;
  if (a && !b) return -1;
  if (a && b && a !== b) return newestFirst ? b.localeCompare(a) : a.localeCompare(b);
  const byRollout = productionRolloutRank(left.productionRollout) - productionRolloutRank(right.productionRollout);
  if (byRollout !== 0) return byRollout;
  const byStatus = (left.jiraStatus ?? "").localeCompare(right.jiraStatus ?? "", undefined, { sensitivity: "base" });
  if (byStatus !== 0) return byStatus;
  const byType = deliveryTypeRank(left.recordType) - deliveryTypeRank(right.recordType);
  if (byType !== 0) return byType;
  return left.key.localeCompare(right.key);
};
/**
 * Record label shown in the report.
 * @param issueType - Jira issue type name.
 */
export const recordTypeForIssue = (issueType: string | null | undefined): string => {
  const value = issueType?.trim().toLowerCase() ?? "";
  if (value === "epic") return "Epic";
  if (value === "technical task") return "Technical Task";
  if (value === "bug") return "Bug";
  if (value === "task") return "Task";
  if (value === "sub-task" || value === "subtask") return "Sub-task";
  if (value === "story" || value === "") return "Story";
  return issueType?.trim() || "Story";
};

const DESIGN_STATUSES = new Set([
  "design",
  "in design",
  "initial design",
  "final design",
  "ready for design",
  "design review",
  "problem discovery",
  "story writing",
]);

/**
 * A title whose job is automation work. A feature that only mentions testing stays.
 * @param summary - Jira summary, the ticket title.
 */
export const isAutomationTaskTitle = (summary: string | null | undefined): boolean =>
  /\bautomation\b/.test(summary?.trim().toLowerCase() ?? "");

/**
 * A design ticket, by title, issue type, or current status.
 * @param issueType - Jira issue type name.
 * @param summary - Jira summary, the ticket title.
 * @param status - Current Jira status.
 */
export const isDesignDeliveryTicket = (
  issueType: string | null | undefined,
  summary?: string | null,
  status?: string | null,
): boolean => {
  const type = issueType?.trim().toLowerCase() ?? "";
  const title = summary?.trim().toLowerCase() ?? "";
  if (/\bdesign\b/.test(title) || type.includes("design")) return true;
  return DESIGN_STATUSES.has(normalizeStatus(status));
};

/**
 * Saved issue types, automation tickets, and design tickets stay out of the delivery list.
 * Automation and design are matched on the issue type and on the title. Design is also matched on the current status.
 * @param issueType - Jira issue type name.
 * @param summary - Jira summary, the ticket title.
 * @param status - Current Jira status.
 * @param excludedIssueTypes - Issue type names saved on the squad Jira config.
 */
export const isExcludedDeliveryTicket = (
  issueType: string | null | undefined,
  summary?: string | null,
  status?: string | null,
  excludedIssueTypes: readonly string[] = [],
): boolean => {
  const value = issueType?.trim().toLowerCase() ?? "";
  if (isAutomationTaskTitle(summary) || isDesignDeliveryTicket(issueType, summary, status)) return true;
  if (!value) return false;
  if (excludedIssueTypes.some((name) => name.trim().toLowerCase() === value)) return true;
  return /\bautomation\b/.test(value);
};

const quoteDeliveryType = (name: string): string => `"${name.replace(/"/g, '\\"')}"`;

/**
 * JQL piece that drops automation and design titles, and the saved issue types the delivery report does not show.
 * @param excludedIssueTypes - Issue type names saved on the squad Jira config.
 */
export const excludedDeliveryTypeJql = (excludedIssueTypes: readonly string[] = []): string => {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const item of excludedIssueTypes) {
    const name = item.trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  const typeClause =
    names.length > 0 ? `issuetype not in (${names.map((name) => quoteDeliveryType(name)).join(", ")}) AND ` : "";
  return `${typeClause}summary !~ "automation" AND summary !~ "design"`;
};

/**
 * Add two hour figures. Both missing stays missing. A missing side is not treated as zero unless the other side exists.
 * @param left - Hours, or null when unknown.
 * @param right - Hours, or null when unknown.
 */
export const addHours = (left: number | null, right: number | null): number | null => {
  if (left == null && right == null) return null;
  return Math.round(((left ?? 0) + (right ?? 0)) * 100) / 100;
};

/**
 * Total logged hours from development and testing. Time outside those two roles is not included.
 * @param development - Actual development hours, or null.
 * @param testing - Actual testing hours, or null.
 */
export const totalActualHours = (development: number | null, testing: number | null): number | null =>
  addHours(development, testing);

/**
 * Turn worklog seconds into hour buckets. A parent story's own worklogs are other.
 * A subtask row passes its own bucket so [FE] or QC time is not left in other.
 * @param ownWorklogSeconds - Seconds logged on this issue.
 * @param subtasks - Child worklogs already classified.
 * @param ownBucket - Bucket for this issue's own worklogs. Omitted means other.
 */
export const hoursFromWorklogs = (
  ownWorklogSeconds: number,
  subtasks: Array<Pick<DeliverySubtaskRef, "bucket" | "seconds">>,
  ownBucket?: WorklogBucket,
): {
  development: number | null;
  testing: number | null;
  other: number | null;
  total: number | null;
} => {
  let developmentSeconds = 0;
  let testingSeconds = 0;
  let otherSeconds = 0;
  let sawDevelopment = false;
  let sawTesting = false;
  let sawOther = false;
  if (ownWorklogSeconds > 0) {
    const bucket = ownBucket ?? "other";
    if (bucket === "development") {
      developmentSeconds += ownWorklogSeconds;
      sawDevelopment = true;
    } else if (bucket === "testing") {
      testingSeconds += ownWorklogSeconds;
      sawTesting = true;
    } else {
      otherSeconds += ownWorklogSeconds;
      sawOther = true;
    }
  }
  for (const subtask of subtasks) {
    if (subtask.seconds <= 0) continue;
    if (subtask.bucket === "development") {
      developmentSeconds += subtask.seconds;
      sawDevelopment = true;
    } else if (subtask.bucket === "testing") {
      testingSeconds += subtask.seconds;
      sawTesting = true;
    } else {
      otherSeconds += subtask.seconds;
      sawOther = true;
    }
  }
  const toHours = (seconds: number, seen: boolean) =>
    seen ? Math.round((seconds / 3600) * 100) / 100 : null;
  const development = toHours(developmentSeconds, sawDevelopment);
  const testing = toHours(testingSeconds, sawTesting);
  const other = toHours(otherSeconds, sawOther);
  return { development, testing, other, total: totalActualHours(development, testing) };
};

/**
 * Inclusive calendar-day bounds for a yyyy-MM-dd range, in UTC.
 * @param day - Date-only string.
 * @param bound - Start of that day, or end of that day.
 */
const dayBoundMs = (day: string, bound: "start" | "end"): number =>
  Date.parse(bound === "start" ? `${day}T00:00:00.000Z` : `${day}T23:59:59.999Z`);

/**
 * Whether an instant falls inside the inclusive date range.
 * @param iso - Timestamp.
 * @param from - Range start, yyyy-MM-dd.
 * @param to - Range end, yyyy-MM-dd.
 */
export const instantInRange = (iso: string | null | undefined, from: string, to: string): boolean => {
  if (!iso) return false;
  const value = Date.parse(iso);
  if (!Number.isFinite(value)) return false;
  return value >= dayBoundMs(from, "start") && value <= dayBoundMs(to, "end");
};

/**
 * Whether a sprint window overlaps the report range. Missing dates do not match.
 * @param start - Sprint start.
 * @param end - Sprint end.
 * @param from - Range start, yyyy-MM-dd.
 * @param to - Range end, yyyy-MM-dd.
 */
export const sprintWindowOverlaps = (
  start: string | null,
  end: string | null,
  from: string,
  to: string,
): boolean => {
  const startMs = start ? Date.parse(start) : end ? Date.parse(end) : Number.NaN;
  const endMs = end ? Date.parse(end) : start ? Date.parse(start) : Number.NaN;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return false;
  return startMs <= dayBoundMs(to, "end") && endMs >= dayBoundMs(from, "start");
};

/**
 * Elapsed calendar days between two timestamps. Same moment is 0. Unknown or reversed is null.
 * @param startIso - Start timestamp.
 * @param endIso - End timestamp.
 */
export const calendarDaysBetween = (startIso: string | null, endIso: string | null): number | null => {
  if (!startIso || !endIso) return null;
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.round((end - start) / DAY_MS);
};

/**
 * Calendar days spent in Blocked, from status changelog intervals.
 * Returns null when Blocked never appears. Does not invent a duration.
 * @param changelog - Status transitions, oldest or newest.
 * @param currentStatus - Status Jira holds now.
 * @param nowIso - Clock used when the issue is still blocked.
 */
export const blockedCalendarDays = (
  changelog: DeliveryChangelogItem[],
  currentStatus: string,
  nowIso: string,
): number | null => {
  const events = changelog
    .filter((item) => item.toStatus && item.created)
    .slice()
    .sort((left, right) => Date.parse(left.created) - Date.parse(right.created));
  let totalMs = 0;
  let sawBlocked = false;
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (!event || normalizeStatus(event.toStatus) !== "blocked") continue;
    const next = events[index + 1]?.created;
    const end = next ?? (normalizeStatus(currentStatus) === "blocked" ? nowIso : null);
    const start = Date.parse(event.created);
    const endMs = end ? Date.parse(end) : Number.NaN;
    if (!Number.isFinite(start) || !Number.isFinite(endMs) || endMs < start) continue;
    totalMs += endMs - start;
    sawBlocked = true;
  }
  if (!sawBlocked) return null;
  return Math.round(totalMs / DAY_MS);
};

const firstStatusAt = (changelog: DeliveryChangelogItem[], statuses: Set<string>): string | null => {
  const hits = changelog
    .filter((item) => item.toStatus && statuses.has(normalizeStatus(item.toStatus)) && item.created)
    .sort((left, right) => Date.parse(left.created) - Date.parse(right.created));
  return hits[0]?.created ?? null;
};

const releaseEvents = (changelog: DeliveryChangelogItem[]): DeliveryChangelogItem[] =>
  changelog
    .filter((item) => item.toStatus && RELEASED_STATUSES.has(normalizeStatus(item.toStatus)) && item.created)
    .slice()
    .sort((left, right) => Date.parse(left.created) - Date.parse(right.created));

export interface ReleaseMatch {
  matched: boolean;
  releaseDate: string | null;
  releaseCompletionDate: string | null;
  source: ReleaseDateSource | null;
}

/**
 * Release dates for a parent story, and whether the release fell in the selected period.
 * Changelog wins. The status-category date is used only when Jira is already released and no release transition was returned.
 * @param issue - Parent issue.
 * @param from - Range start.
 * @param to - Range end.
 */
export const matchReleasedInPeriod = (issue: DeliveryIssueInput, from: string, to: string): ReleaseMatch => {
  const events = releaseEvents(issue.changelog);
  if (events.length > 0) {
    const inPeriod = events.filter((event) => instantInRange(event.created, from, to));
    const first = events[0]?.created ?? null;
    const last = events[events.length - 1]?.created ?? null;
    return {
      matched: inPeriod.length > 0,
      releaseDate: first,
      releaseCompletionDate: last && last !== first ? last : null,
      source: "changelog",
    };
  }
  if (isParentReleasedStatus(issue.status) && instantInRange(issue.statusCategoryChangeDate, from, to)) {
    return {
      matched: true,
      releaseDate: issue.statusCategoryChangeDate,
      releaseCompletionDate: null,
      source: "status-category",
    };
  }
  if (isParentReleasedStatus(issue.status) && issue.statusCategoryChangeDate) {
    return {
      matched: false,
      releaseDate: issue.statusCategoryChangeDate,
      releaseCompletionDate: null,
      source: "status-category",
    };
  }
  return { matched: false, releaseDate: null, releaseCompletionDate: null, source: null };
};

/**
 * Work happened in the period when a sprint overlaps it, or a changelog or worklog timestamp falls inside it.
 * @param issue - Parent issue.
 * @param from - Range start.
 * @param to - Range end.
 * @param overlappingSprintIds - Sprint ids already known to overlap the range.
 */
export const matchesWorkedPeriod = (
  issue: DeliveryIssueInput,
  from: string,
  to: string,
  overlappingSprintIds: ReadonlySet<number>,
): boolean => {
  if (
    issue.sprints.some(
      (sprint) =>
        (sprint.id != null && overlappingSprintIds.has(sprint.id)) ||
        sprintWindowOverlaps(sprint.startDate, sprint.endDate, from, to),
    )
  ) {
    return true;
  }
  return issue.activityAt.some((stamp) => instantInRange(stamp, from, to));
};

const DONE_STATUSES = new Set(["done", "completed"]);
const PRODUCTION_STATUSES = new Set(["production", "released"]);
const CLOSED_STATUS = "closed";

/** Production, Released, and Closed all mean the ticket is on production. */
const isShippedStatus = (status: string): boolean => PRODUCTION_STATUSES.has(status) || status === CLOSED_STATUS;

const DONE_PRODUCTION_TYPES = new Set(["bug", "production bug", "task", "technical task", "spike"]);

/**
 * Bug, Production Bug, Task, Technical Task, and Spike end at Done. That Done status is their move to production.
 * Production or Released still counts when that is the status.
 * @param issueType - Jira issue type name.
 */
export const isDoneProductionType = (issueType: string | null | undefined): boolean =>
  DONE_PRODUCTION_TYPES.has((issueType ?? "").trim().toLowerCase());

/**
 * Whether this row is a Jira subtask.
 * @param issue - Issue type and the Jira subtask flag.
 */
export const isDeliverySubtask = (issue: { isSubtask?: boolean; issueType?: string | null }): boolean => {
  if (issue.isSubtask) return true;
  const type = (issue.issueType ?? "").trim().toLowerCase();
  return type === "sub-task" || type === "subtask";
};

export type ProductionRollout = "fully" | "partially" | "not-on-production";

export const PRODUCTION_ROLLOUT_LABEL: Record<ProductionRollout, string> = {
  fully: "Fully",
  partially: "Partially",
  "not-on-production": "Not on production",
};

/** A child status string, or a child with its issue type so Done can count for Bug, Task, and Technical Task. */
export type ProductionRolloutChild = string | { status?: string | null; issueType?: string | null };

/**
 * Whether one epic child is on production.
 * A status string counts Production, Released, and Closed. A child object also counts Done for Bug, Task, and Technical Task.
 * @param child - Status name, or status plus issue type.
 */
const rolloutChildOnProduction = (child: ProductionRolloutChild): boolean => {
  const status = normalizeStatus(typeof child === "string" ? child : child.status);
  const issueType = typeof child === "string" ? null : child.issueType;
  if (isShippedStatus(status)) return true;
  return isDoneProductionType(issueType) && DONE_STATUSES.has(status);
};

/**
 * Whether the ticket is on production from the status it has now.
 * Bug, Task, and Technical Task are fully on production when that status is Done.
 * Every other non-epic type is fully on production when its status is Production, Released, or Closed.
 * An epic is fully on production when every child is, partially when some children are, and not on production when none are.
 * An epic with no children uses its own status.
 * @param issueType - Jira issue type.
 * @param status - Current status of this ticket.
 * @param childStatuses - Statuses of the epic's children. Ignored for other types.
 */
export const productionRolloutForIssue = (
  issueType: string | null | undefined,
  status: string | null | undefined,
  childStatuses: ProductionRolloutChild[] = [],
): ProductionRollout => {
  const onProduction = (value: string | null | undefined, type?: string | null) =>
    isShippedStatus(normalizeStatus(value)) || (isDoneProductionType(type) && DONE_STATUSES.has(normalizeStatus(value)));
  if ((issueType ?? "").trim().toLowerCase() !== "epic") return onProduction(status, issueType) ? "fully" : "not-on-production";
  if (childStatuses.length === 0) return onProduction(status, issueType) ? "fully" : "not-on-production";
  const released = childStatuses.filter((child) => rolloutChildOnProduction(child)).length;
  if (released === childStatuses.length) return "fully";
  if (released > 0) return "partially";
  return "not-on-production";
};
const WAITING_RELEASE_STATUSES = new Set(["ready for production", "staging"]);

/**
 * Status at the end of the reporting period, replayed from the changelog.
 * Returns null when the history does not say. The current status is not used as a guess.
 * @param changelog - Status changes, oldest or newest.
 * @param to - Inclusive range end, yyyy-MM-dd.
 */
export const statusAtPeriodEnd = (changelog: DeliveryChangelogItem[], to: string): string | null => {
  const end = dayBoundMs(to, "end");
  const events = changelog
    .filter((item) => item.created && Number.isFinite(Date.parse(item.created)))
    .slice()
    .sort((left, right) => Date.parse(left.created) - Date.parse(right.created));
  let status: string | null = null;
  for (const event of events) {
    if (Date.parse(event.created) > end) {
      if (!status && event.fromStatus) return event.fromStatus;
      break;
    }
    if (event.toStatus) status = event.toStatus;
  }
  return status;
};

interface ProductionDelivery {
  onProduction: boolean;
  releaseDate: string | null;
  releasedInPeriod: boolean;
}

/**
 * Latest changelog transition into one of the statuses at or before the cutoff.
 * @param changelog - Status changes.
 * @param statuses - Normalized status names that count.
 * @param endMs - Inclusive cutoff in milliseconds.
 */
const lastTransitionAt = (changelog: DeliveryChangelogItem[], statuses: Set<string>, endMs: number): string | null => {
  let latest: string | null = null;
  let latestMs = Number.NEGATIVE_INFINITY;
  for (const item of changelog) {
    if (!item.toStatus || !item.created || !statuses.has(normalizeStatus(item.toStatus))) continue;
    const at = Date.parse(item.created);
    if (!Number.isFinite(at) || at > endMs || at < latestMs) continue;
    latest = item.created;
    latestMs = at;
  }
  return latest;
};

/**
 * Status in effect at an instant, from the changelog only.
 * Returns null when the history does not reach that instant.
 * @param changelog - Status changes.
 * @param atMs - Instant in milliseconds.
 */
const statusAtMs = (changelog: DeliveryChangelogItem[], atMs: number): string | null => {
  const events = changelog
    .filter((item) => item.created && Number.isFinite(Date.parse(item.created)))
    .slice()
    .sort((left, right) => Date.parse(left.created) - Date.parse(right.created));
  let status: string | null = null;
  for (const event of events) {
    if (Date.parse(event.created) > atMs) {
      if (!status && event.fromStatus) return event.fromStatus;
      break;
    }
    if (event.toStatus) status = event.toStatus;
  }
  return status;
};

/**
 * Whether the parent was on production at an instant.
 * Bug, Task, and Technical Task parents use their Done transition. Other parents use Production or Released.
 * A missing changelog does not fall back to the parent's current status.
 * @param parent - Parent history. Null when the parent was not loaded.
 * @param atMs - Instant in milliseconds.
 */
const parentOnProductionAt = (parent: DeliveryParentSnapshot | null | undefined, atMs: number): boolean => {
  if (!parent || !Number.isFinite(atMs)) return false;
  const status = normalizeStatus(statusAtMs(parent.changelog, atMs));
  if (PRODUCTION_STATUSES.has(status)) return true;
  if (status === CLOSED_STATUS) return true;
  return isDoneProductionType(parent.issueType) && DONE_STATUSES.has(status);
};

/**
 * The parent's release instant at or before the cutoff. Null when the parent is not on production by then.
 * Bug, Task, and Technical Task parents use Done. Other parents use Production or Released.
 * @param parent - Parent history.
 * @param endMs - Inclusive cutoff in milliseconds.
 */
const parentReleaseAt = (parent: DeliveryParentSnapshot | null | undefined, endMs: number): string | null => {
  if (!parent || !parentOnProductionAt(parent, endMs)) return null;
  const status = normalizeStatus(statusAtMs(parent.changelog, endMs));
  const changelog = parent.changelog ?? [];
  if (PRODUCTION_STATUSES.has(status)) return lastTransitionAt(changelog, PRODUCTION_STATUSES, endMs);
  if (status === CLOSED_STATUS) {
    return (
      lastTransitionAt(changelog, PRODUCTION_STATUSES, endMs) ??
      (isDoneProductionType(parent.issueType) ? lastTransitionAt(changelog, DONE_STATUSES, endMs) : null) ??
      lastTransitionAt(changelog, new Set([CLOSED_STATUS]), endMs)
    );
  }
  if (isDoneProductionType(parent.issueType) && DONE_STATUSES.has(status)) return lastTransitionAt(changelog, DONE_STATUSES, endMs);
  return lastTransitionAt(changelog, PRODUCTION_STATUSES, endMs) ?? lastTransitionAt(changelog, DONE_STATUSES, endMs);
};

/**
 * On-production state and the release date for one issue inside one period.
 * Bug, Task, and Technical Task use Done, and also Production or Released when that is the status. A subtask that stays on its own uses its parent's
 * release date, not its own Done day. Other types use Production or Released.
 * No release date is invented from created, updated, sprint, or the current clock.
 * @param issue - Ticket, including a parent snapshot when this row is a subtask.
 * @param from - Range start, yyyy-MM-dd.
 * @param to - Range end, yyyy-MM-dd.
 */
const productionDelivery = (issue: DeliveryIssueInput, from: string, to: string): ProductionDelivery => {
  const endMs = dayBoundMs(to, "end");
  const atEnd = normalizeStatus(statusAtPeriodEnd(issue.changelog, to));
  if (isDeliverySubtask(issue)) {
    const parentDate = parentReleaseAt(issue.parentSnapshot, endMs);
    return {
      onProduction: parentDate != null,
      releaseDate: parentDate,
      releasedInPeriod: parentDate != null && instantInRange(parentDate, from, to),
    };
  }
  if (isDoneProductionType(issue.issueType)) {
    const shippedAt = lastTransitionAt(issue.changelog, PRODUCTION_STATUSES, endMs);
    if (PRODUCTION_STATUSES.has(atEnd) && shippedAt != null) {
      return {
        onProduction: true,
        releaseDate: shippedAt,
        releasedInPeriod: instantInRange(shippedAt, from, to),
      };
    }
    const doneAt = lastTransitionAt(issue.changelog, DONE_STATUSES, endMs);
    if (atEnd === CLOSED_STATUS) {
      const closedAt = lastTransitionAt(issue.changelog, new Set([CLOSED_STATUS]), endMs);
      const releaseDate = shippedAt ?? doneAt ?? closedAt;
      return {
        onProduction: releaseDate != null,
        releaseDate,
        releasedInPeriod: releaseDate != null && instantInRange(releaseDate, from, to),
      };
    }
    const onProduction = DONE_STATUSES.has(atEnd) && doneAt != null;
    return {
      onProduction,
      releaseDate: onProduction ? doneAt : null,
      releasedInPeriod: onProduction && doneAt != null && instantInRange(doneAt, from, to),
    };
  }
  const inRange = issue.changelog.filter((item) => item.toStatus && instantInRange(item.created, from, to));
  const currentStatus = normalizeStatus(issue.status);
  const quietProduction =
    inRange.length === 0 &&
    instantInRange(issue.statusCategoryChangeDate, from, to) &&
    (PRODUCTION_STATUSES.has(currentStatus) || currentStatus === CLOSED_STATUS);
  const shippedAt = lastTransitionAt(issue.changelog, PRODUCTION_STATUSES, endMs);
  const closedAt = lastTransitionAt(issue.changelog, new Set([CLOSED_STATUS]), endMs);
  const closedOnly = firstStatusAt(issue.changelog, PRODUCTION_STATUSES) == null;
  return {
    onProduction: (PRODUCTION_STATUSES.has(atEnd) && shippedAt != null) || (atEnd === CLOSED_STATUS && (shippedAt != null || closedAt != null)) || quietProduction,
    releaseDate:
      firstStatusAt(issue.changelog, PRODUCTION_STATUSES) ??
      firstStatusAt(issue.changelog, new Set([CLOSED_STATUS])) ??
      (isShippedStatus(currentStatus) ? issue.statusCategoryChangeDate : null),
    releasedInPeriod:
      issue.changelog.some(
        (event) => PRODUCTION_STATUSES.has(normalizeStatus(event.toStatus)) && instantInRange(event.created, from, to),
      ) ||
      (closedOnly &&
        issue.changelog.some(
          (event) => normalizeStatus(event.toStatus) === CLOSED_STATUS && instantInRange(event.created, from, to),
        )) ||
      quietProduction,
  };
};

/**
 * Independent activity flags for one issue. A release during the period does not by itself count as work.
 * Done is completed. Production and Released are shipped. Bug, Task, and Technical Task end at Done, so Done is their release.
 * A subtask that is listed on its own uses its parent's release date. The cutoff is the end of the period, not today.
 * @param issue - Ticket with changelog and sprints when those have been read.
 * @param from - Range start.
 * @param to - Range end.
 * @param overlappingSprintIds - Sprint ids that overlap the range.
 */
export const activityFlagsForIssue = (
  issue: DeliveryIssueInput,
  from: string,
  to: string,
  overlappingSprintIds: ReadonlySet<number>,
): DeliveryActivityFlags => {
  const events = issue.changelog.filter((item) => item.toStatus && instantInRange(item.created, from, to));
  const ignoredStamps = new Set(
    events
      .filter((event) => {
        const status = normalizeStatus(event.toStatus);
        return isShippedStatus(status) || isProductTeamStatus(status);
      })
      .map((event) => event.created),
  );
  const workedByStatus = events.some((event) => {
    const status = normalizeStatus(event.toStatus);
    return status.length > 0 && !isProductTeamStatus(status) && !isShippedStatus(status);
  });
  const workedBySprint = issue.sprints.some(
    (sprint) =>
      (sprint.id != null && overlappingSprintIds.has(sprint.id)) ||
      sprintWindowOverlaps(sprint.startDate, sprint.endDate, from, to),
  );
  const workedByLog = issue.activityAt.some((stamp) => instantInRange(stamp, from, to) && !ignoredStamps.has(stamp));
  const quietCategory = events.length === 0 && instantInRange(issue.statusCategoryChangeDate, from, to);
  const current = normalizeStatus(issue.status);
  const atEnd = normalizeStatus(statusAtPeriodEnd(issue.changelog, to) ?? (quietCategory ? issue.status : null));
  const delivery = productionDelivery(issue, from, to);
  return {
    workedInPeriod: workedByStatus || workedBySprint || workedByLog,
    completedInPeriod:
      events.some((event) => DONE_STATUSES.has(normalizeStatus(event.toStatus))) ||
      (quietCategory && DONE_STATUSES.has(current)),
    releasedInPeriod: delivery.releasedInPeriod,
    createdInPeriod: instantInRange(issue.created, from, to),
    completedNotReleased: WAITING_RELEASE_STATUSES.has(atEnd) || (DONE_STATUSES.has(atEnd) && !delivery.onProduction),
    inProgressAtPeriodEnd: KNOWN_IN_PROGRESS.has(atEnd),
  };
};

/**
 * A ticket belongs in the report when the squad worked it or released it in the period.
 * Completed and waiting for release do not add a ticket. Created-in-period alone does not qualify.
 * @param flags - Flags for one issue.
 */
export const includeDeliveryActivity = (
  flags: Pick<DeliveryActivityFlags, "workedInPeriod" | "releasedInPeriod">,
): boolean => flags.workedInPeriod || flags.releasedInPeriod;

const uniqueSprints = (sprints: DeliverySprintRef[]): DeliverySprintRef[] => {
  const seen = new Set<string>();
  const unique: DeliverySprintRef[] = [];
  for (const sprint of sprints) {
    const key = sprint.id != null ? `id:${sprint.id}` : `name:${sprint.name.trim().toLowerCase()}`;
    if (!sprint.name.trim() || seen.has(key)) continue;
    seen.add(key);
    unique.push(sprint);
  }
  return unique;
};

const earliestIso = (values: Array<string | null | undefined>): string | null => {
  const stamps = values.filter((value): value is string => !!value && Number.isFinite(Date.parse(value)));
  stamps.sort((left, right) => Date.parse(left) - Date.parse(right));
  return stamps[0] ?? null;
};

const latestIso = (values: Array<string | null | undefined>): string | null => {
  const stamps = values.filter((value): value is string => !!value && Number.isFinite(Date.parse(value)));
  stamps.sort((left, right) => Date.parse(right) - Date.parse(left));
  return stamps[0] ?? null;
};

const sprintStartedName = (sprints: DeliverySprintRef[]): string | null => {
  const ordered = uniqueSprints(sprints).slice().sort((left, right) => {
    const leftMs = left.startDate ? Date.parse(left.startDate) : Number.POSITIVE_INFINITY;
    const rightMs = right.startDate ? Date.parse(right.startDate) : Number.POSITIVE_INFINITY;
    return leftMs - rightMs;
  });
  return ordered[0]?.name ?? null;
};

const sprintCompletedName = (sprints: DeliverySprintRef[], releaseDate: string | null): string | null => {
  if (!releaseDate) return null;
  const releaseMs = Date.parse(releaseDate);
  if (!Number.isFinite(releaseMs)) return null;
  const hit = uniqueSprints(sprints).find((sprint) => {
    const start = sprint.startDate ? Date.parse(sprint.startDate) : Number.NaN;
    const end = sprint.endDate ? Date.parse(sprint.endDate) : Number.NaN;
    if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
    return releaseMs >= start && releaseMs <= end;
  });
  return hit?.name ?? null;
};

const joinNotes = (values: Array<string | null | undefined>): string | null => {
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const text = value?.trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    parts.push(text);
  }
  if (parts.length === 0) return null;
  const joined = parts.join(" | ");
  return joined.length > 1000 ? `${joined.slice(0, 1000)}…` : joined;
};

interface BuiltIssue {
  issue: DeliveryIssueInput;
  matched: boolean;
  workedInPeriod: boolean;
  releasedInPeriod: boolean;
  completedInPeriod: boolean;
  createdInPeriod: boolean;
  completedNotReleased: boolean;
  inProgressAtPeriodEnd: boolean;
  hours: ReturnType<typeof hoursFromWorklogs>;
  release: ReleaseMatch;
  deliveryStatus: DeliveryStatus;
  releaseStatus: ReleaseStatus;
  developmentStart: string | null;
  developmentEnd: string | null;
  testingStart: string | null;
  testingEnd: string | null;
  blockedDurationDays: number | null;
  cancellationDate: string | null;
  sprints: DeliverySprintRef[];
  outcome: DeliveryOutcome | null;
  outcomeAt: string | null;
  onProduction: boolean;
  productionReleaseDate: string | null;
}

/**
 * Derive one issue's hours, dates, and whether it belongs in this period.
 * @param issue - Parent issue gathered from Jira.
 * @param mode - Worked in the period, or released in the period.
 * @param from - Range start.
 * @param to - Range end.
 * @param overlappingSprintIds - Sprints that overlap the range.
 * @param nowIso - Clock for an issue that is still blocked.
 */
const buildIssue = (
  issue: DeliveryIssueInput,
  _mode: DeliveryMode,
  from: string,
  to: string,
  overlappingSprintIds: ReadonlySet<number>,
  nowIso: string,
  trust = false,
): BuiltIssue => {
  const release = matchReleasedInPeriod(issue, from, to);
  const flags = activityFlagsForIssue(issue, from, to, overlappingSprintIds);
  const delivery = productionDelivery(issue, from, to);
  const workedInPeriod = flags.workedInPeriod;
  const releasedInPeriod = flags.releasedInPeriod;
  const matched = trust || includeDeliveryActivity(flags);
  const classified = classifyDeliveryIssue(issue, from, to, overlappingSprintIds);
  const developmentStart = firstStatusAt(issue.changelog, DEV_START);
  const developmentEnd = firstStatusAt(issue.changelog, DEV_END);
  const testingStart = firstStatusAt(issue.changelog, TEST_START);
  const testingEnd = firstStatusAt(issue.changelog, TEST_END);
  const cancellationDate = CANCELLED_STATUSES.has(normalizeStatus(issue.status))
    ? firstStatusAt(issue.changelog, CANCELLED_STATUSES)
    : null;
  return {
    issue,
    matched,
    workedInPeriod,
    releasedInPeriod,
    completedInPeriod: flags.completedInPeriod,
    createdInPeriod: flags.createdInPeriod,
    completedNotReleased: flags.completedNotReleased,
    inProgressAtPeriodEnd: flags.inProgressAtPeriodEnd,
    hours: hoursFromWorklogs(
      issue.ownWorklogSeconds,
      issue.subtasks,
      issue.isSubtask ? worklogBucketForSubtaskSummary(issue.summary) : undefined,
    ),
    release,
    deliveryStatus: deliveryStatusForParent(issue.status),
    releaseStatus: releaseStatusForParent(issue.status),
    developmentStart,
    developmentEnd,
    testingStart,
    testingEnd,
    blockedDurationDays: blockedCalendarDays(issue.changelog, issue.status, nowIso),
    cancellationDate,
    sprints: uniqueSprints(issue.sprints),
    outcome: classified?.outcome ?? null,
    outcomeAt: classified?.outcomeAt ?? null,
    onProduction: delivery.onProduction,
    productionReleaseDate: delivery.releaseDate,
  };
};

const notesFor = (
  issue: DeliveryIssueInput,
  deliveryStatus: DeliveryStatus,
): { releaseNotes: string | null; blockerDetails: string | null; cancellationReason: string | null; notes: string | null } => {
  const comment = issue.comment?.trim() || null;
  if (!comment) {
    return { releaseNotes: null, blockerDetails: null, cancellationReason: null, notes: null };
  }
  if (deliveryStatus === "cancelled") {
    return { releaseNotes: null, blockerDetails: null, cancellationReason: comment, notes: null };
  }
  if (deliveryStatus === "blocked") {
    return { releaseNotes: null, blockerDetails: comment, cancellationReason: null, notes: null };
  }
  if (deliveryStatus === "fully-released") {
    return { releaseNotes: comment, blockerDetails: null, cancellationReason: null, notes: null };
  }
  return { releaseNotes: null, blockerDetails: null, cancellationReason: null, notes: comment };
};

const toChild = (built: BuiltIssue): DeliveryChildRecord => {
  const notes = notesFor(built.issue, built.deliveryStatus);
  return {
    key: built.issue.key,
    name: built.issue.summary || built.issue.key,
    issueType: recordTypeForIssue(built.issue.issueType),
    jiraStatus: built.issue.status,
    deliveryStatus: built.deliveryStatus,
    releaseStatus: built.releaseStatus,
    matchedPeriod: built.matched,
    workedInPeriod: built.workedInPeriod,
    releasedInPeriod: built.releasedInPeriod,
    releaseDate: built.release.releaseDate,
    estimatedDevelopmentHours: built.issue.estimatedDevelopmentHours,
    estimatedTestingHours: built.issue.estimatedTestingHours,
    actualDevelopmentHours: built.hours.development,
    actualTestingHours: built.hours.testing,
    actualOtherHours: built.hours.other,
    totalActualHours: built.hours.total,
    sprintCount: built.sprints.length,
    sprintNames: built.sprints.map((sprint) => sprint.name),
    subtasks: built.issue.subtasks.map((subtask) => ({
      key: subtask.key,
      summary: subtask.summary,
      bucket: subtask.bucket,
    })),
    releaseNotes: notes.releaseNotes,
    blockerDetails: notes.blockerDetails,
    cancellationReason: notes.cancellationReason,
  };
};

const recordFromBuilt = (built: BuiltIssue, children: DeliveryChildRecord[]): DeliveryRecord => {
  const notes = notesFor(built.issue, built.deliveryStatus);
  const releaseDate = built.release.releaseDate;
  return {
    key: built.issue.key,
    name: built.issue.summary || built.issue.key,
    recordType: recordTypeForIssue(built.issue.issueType),
    parentEpicKey: built.issue.parentType?.trim().toLowerCase() === "epic" ? built.issue.parentKey : null,
    parentEpicName: built.issue.parentType?.trim().toLowerCase() === "epic" ? built.issue.parentSummary : null,
    parentKey: built.issue.parentKey,
    deliveryStatus: built.deliveryStatus,
    releaseStatus: built.releaseStatus,
    workedInPeriod: built.workedInPeriod,
    releasedInPeriod: built.releasedInPeriod,
    completedInPeriod: built.completedInPeriod,
    createdInPeriod: built.createdInPeriod,
    completedNotReleased: built.completedNotReleased,
    inProgressAtPeriodEnd: built.inProgressAtPeriodEnd,
    jiraStatus: built.issue.status,
    productionRollout:
      (built.issue.issueType ?? "").trim().toLowerCase() === "epic"
        ? productionRolloutForIssue(built.issue.issueType, built.issue.status)
        : built.onProduction
          ? "fully"
          : "not-on-production",
    developmentStart: built.developmentStart,
    developmentEnd: built.developmentEnd,
    developmentDurationDays: calendarDaysBetween(built.developmentStart, built.developmentEnd),
    estimatedDevelopmentHours: built.issue.estimatedDevelopmentHours,
    testingStart: built.testingStart,
    testingEnd: built.testingEnd,
    testingDurationDays: calendarDaysBetween(built.testingStart, built.testingEnd),
    estimatedTestingHours: built.issue.estimatedTestingHours,
    actualDevelopmentHours: built.hours.development,
    actualTestingHours: built.hours.testing,
    actualOtherHours: built.hours.other,
    totalActualHours: built.hours.total,
    sprintCount: built.sprints.length,
    sprintNames: built.sprints.map((sprint) => sprint.name),
    sprintStarted: sprintStartedName(built.sprints),
    sprintCompleted: sprintCompletedName(built.sprints, releaseDate),
    carriedOver: built.sprints.length > 1,
    outcome: built.outcome,
    outcomeAt: built.outcomeAt,
    scheduleMark: scheduleMarkFor(built.outcome, built.sprints.length),
    productionReleaseDate: built.productionReleaseDate,
    productionReleaseCompletionDate: built.release.releaseCompletionDate,
    releaseDateSource: built.release.source,
    lifecycleDurationDays: calendarDaysBetween(
      earliestIso([built.developmentStart, built.testingStart, built.issue.changelog[0]?.created, built.sprints[0]?.startDate]),
      latestIso([built.release.releaseCompletionDate, releaseDate, built.testingEnd, built.developmentEnd]),
    ),
    blockedDurationDays: built.blockedDurationDays,
    releaseNotes: notes.releaseNotes,
    blockerDetails: notes.blockerDetails,
    cancellationReason: notes.cancellationReason,
    cancellationDate: built.cancellationDate,
    notes: notes.notes,
    children,
  };
};

/**
 * Epic delivery from its child stories. No children falls back to the Epic's own status.
 * Partial exists only here.
 * @param children - Child story records.
 * @param epicStatus - Epic status when it has no children in the report.
 */
export const epicStatusFromChildren = (
  children: Array<Pick<DeliveryChildRecord, "deliveryStatus" | "releaseStatus">>,
  epicStatus: string,
): { deliveryStatus: DeliveryStatus; releaseStatus: ReleaseStatus } => {
  if (children.length === 0) {
    return {
      deliveryStatus: deliveryStatusForParent(epicStatus),
      releaseStatus: releaseStatusForParent(epicStatus),
    };
  }
  const released = children.filter((child) => child.releaseStatus === "fully-released").length;
  if (released === children.length) {
    return { deliveryStatus: "fully-released", releaseStatus: "fully-released" };
  }
  if (released > 0) {
    return { deliveryStatus: "partially-released", releaseStatus: "partially-released" };
  }
  if (children.every((child) => child.deliveryStatus === "cancelled")) {
    return { deliveryStatus: "cancelled", releaseStatus: "not-released" };
  }
  if (children.some((child) => child.deliveryStatus === "blocked")) {
    return { deliveryStatus: "blocked", releaseStatus: "not-released" };
  }
  if (children.every((child) => child.deliveryStatus === "completed-not-released")) {
    return { deliveryStatus: "completed-not-released", releaseStatus: "not-released" };
  }
  if (children.every((child) => child.deliveryStatus === "backlog")) {
    return { deliveryStatus: "backlog", releaseStatus: "not-released" };
  }
  if (children.every((child) => child.deliveryStatus === "no-status")) {
    return { deliveryStatus: "no-status", releaseStatus: "not-released" };
  }
  if (children.every((child) => child.deliveryStatus === "other")) {
    return { deliveryStatus: "other", releaseStatus: "not-released" };
  }
  return { deliveryStatus: "in-progress", releaseStatus: "not-released" };
};

export type ChildEstimate = {
  key: string;
  parentKey: string | null;
  development: number | null;
  testing: number | null;
};

/**
 * Estimate hours for one ticket. A filled field on the ticket wins.
 * An empty field uses the same field on its children, and those children do the same with their own children.
 * The caller passes only children that belong to this squad.
 * @param issues - The ticket and the squad's descendants that have already been read.
 * @param key - Ticket to total.
 */
export const estimateHoursFromChildren = (issues: ChildEstimate[], key: string): { development: number | null; testing: number | null } => {
  const byKey = new Map(issues.map((issue) => [issue.key.trim().toUpperCase(), issue]));
  const childrenOf = new Map<string, string[]>();
  for (const issue of issues) {
    const parentKey = issue.parentKey?.trim().toUpperCase() ?? "";
    if (!parentKey) continue;
    const children = childrenOf.get(parentKey) ?? [];
    children.push(issue.key.trim().toUpperCase());
    childrenOf.set(parentKey, children);
  }
  const memo = new Map<string, { development: number | null; testing: number | null }>();
  const visit = (current: string): { development: number | null; testing: number | null } => {
    const saved = memo.get(current);
    if (saved) return saved;
    const issue = byKey.get(current);
    const own = { development: issue?.development ?? null, testing: issue?.testing ?? null };
    memo.set(current, own);
    const children = childrenOf.get(current) ?? [];
    if (children.length === 0) return own;
    const rolled = {
      development: own.development ?? sumField(children.map((child) => visit(child).development)),
      testing: own.testing ?? sumField(children.map((child) => visit(child).testing)),
    };
    memo.set(current, rolled);
    return rolled;
  };
  return visit(key.trim().toUpperCase());
};

const sumField = (values: Array<number | null>): number | null =>
  values.reduce<number | null>((total, value) => addHours(total, value), null);

const averageDays = (values: Array<number | null>): number | null => {
  const present = values.filter((value): value is number => value != null);
  if (present.length === 0) return null;
  const total = present.reduce((sum, value) => sum + value, 0);
  return Math.round((total / present.length) * 10) / 10;
};

/**
 * Summary counted from main rows only, so Epic children are not counted again.
 * @param records - Report rows.
 */
const recordsForHourTotals = (records: DeliveryRecord[]): DeliveryRecord[] => {
  const keys = new Set(records.map((record) => record.key.trim().toUpperCase()));
  return records.filter((record) => {
    const parentKey = (record.parentKey ?? record.parentEpicKey)?.trim().toUpperCase() ?? "";
    return !parentKey || !keys.has(parentKey);
  });
};

export const summarizeDeliveryRecords = (records: DeliveryRecord[], stillWorking = 0): DeliverySummary => {
  const hourRecords = recordsForHourTotals(records);
  const sprintKeys = new Set<string>();
  for (const record of records) {
    for (const name of record.sprintNames) {
      sprintKeys.add(name.trim().toLowerCase());
    }
  }
  return {
    recordCount: records.length,
    fullyReleased: records.filter((record) => record.deliveryStatus === "fully-released").length,
    partiallyReleased: records.filter((record) => record.deliveryStatus === "partially-released").length,
    completedNotReleased: records.filter((record) => record.completedNotReleased === true).length,
    inProgress: records.filter((record) => record.deliveryStatus === "in-progress").length,
    backlog: records.filter((record) => record.deliveryStatus === "backlog").length,
    noStatus: records.filter((record) => record.deliveryStatus === "no-status").length,
    otherStatus: records.filter((record) => record.deliveryStatus === "other").length,
    blocked: records.filter((record) => record.outcome === "blocked").length,
    cancelled: records.filter((record) => record.outcome === "cancelled").length,
    notReleased: records.filter((record) => record.releaseStatus === "not-released").length,
    workedInPeriod: records.filter((record) => record.workedInPeriod === true).length,
    releasedInPeriod: records.filter((record) => record.releasedInPeriod === true).length,
    completedInPeriod: records.filter((record) => record.completedInPeriod === true).length,
    inProgressAtPeriodEnd: records.filter((record) => record.inProgressAtPeriodEnd === true).length,
    shipped: records.filter((record) => record.outcome === "shipped").length,
    onTime: records.filter((record) => record.scheduleMark === "on-time").length,
    carriedOverCount: records.filter((record) => record.scheduleMark === "carried-over").length,
    returnedToBacklog: records.filter((record) => record.outcome === "returned-to-backlog").length,
    stillWorking,
    totalEstimatedDevelopmentHours: sumField(hourRecords.map((record) => record.estimatedDevelopmentHours)),
    totalEstimatedTestingHours: sumField(hourRecords.map((record) => record.estimatedTestingHours)),
    totalActualDevelopmentHours: sumField(records.map((record) => record.actualDevelopmentHours)),
    totalActualTestingHours: sumField(records.map((record) => record.actualTestingHours)),
    totalActualOtherHours: sumField(records.map((record) => record.actualOtherHours)),
    totalActualEngineeringHours: sumField(records.map((record) => record.totalActualHours)),
    averageDevelopmentDurationDays: averageDays(records.map((record) => record.developmentDurationDays)),
    averageTestingDurationDays: averageDays(records.map((record) => record.testingDurationDays)),
    averageLifecycleDurationDays: averageDays(records.map((record) => record.lifecycleDurationDays)),
    sprintCount: sprintKeys.size,
  };
};

const epicRecord = (epic: BuiltIssue, children: BuiltIssue[]): DeliveryRecord => {
  const childRecords = children.map(toChild);
  const status = epicStatusFromChildren(childRecords, epic.issue.status);
  const useChildren = childRecords.length > 0;
  const estimatedDevelopmentHours = useChildren
    ? sumField(childRecords.map((child) => child.estimatedDevelopmentHours))
    : epic.issue.estimatedDevelopmentHours;
  const estimatedTestingHours = useChildren
    ? sumField(childRecords.map((child) => child.estimatedTestingHours))
    : epic.issue.estimatedTestingHours;
  const actualDevelopmentHours = useChildren
    ? sumField([epic.hours.development, ...childRecords.map((child) => child.actualDevelopmentHours)])
    : epic.hours.development;
  const actualTestingHours = useChildren
    ? sumField([epic.hours.testing, ...childRecords.map((child) => child.actualTestingHours)])
    : epic.hours.testing;
  const actualOtherHours = useChildren
    ? sumField([epic.hours.other, ...childRecords.map((child) => child.actualOtherHours)])
    : epic.hours.other;
  const sprints = uniqueSprints([epic.issue, ...children].flatMap((item) => item.sprints));
  const releaseDates = childRecords.map((child) => child.releaseDate);
  const completionDates = children.map((child) => child.release.releaseCompletionDate ?? child.release.releaseDate);
  const releaseDate = earliestIso(releaseDates);
  const fully = status.releaseStatus === "fully-released";
  const developmentStart = earliestIso([epic.developmentStart, ...children.map((child) => child.developmentStart)]);
  const developmentEnd = latestIso([epic.developmentEnd, ...children.map((child) => child.developmentEnd)]);
  const testingStart = earliestIso([epic.testingStart, ...children.map((child) => child.testingStart)]);
  const testingEnd = latestIso([epic.testingEnd, ...children.map((child) => child.testingEnd)]);
  const source = children.some((child) => child.release.source === "status-category")
    ? "status-category"
    : children.some((child) => child.release.source === "changelog") || epic.release.source
      ? epic.release.source ?? "changelog"
      : null;
  const notes = notesFor(epic.issue, status.deliveryStatus);
  return {
    key: epic.issue.key,
    name: epic.issue.summary || epic.issue.key,
    recordType: "Epic",
    parentEpicKey: null,
    parentEpicName: null,
    parentKey: null,
    deliveryStatus: status.deliveryStatus,
    releaseStatus: status.releaseStatus,
    workedInPeriod: epic.workedInPeriod || children.some((child) => child.workedInPeriod),
    releasedInPeriod: epic.releasedInPeriod || children.some((child) => child.releasedInPeriod),
    completedInPeriod: epic.completedInPeriod || children.some((child) => child.completedInPeriod),
    createdInPeriod: epic.createdInPeriod,
    completedNotReleased: epic.completedNotReleased || children.some((child) => child.completedNotReleased),
    inProgressAtPeriodEnd: epic.inProgressAtPeriodEnd || children.some((child) => child.inProgressAtPeriodEnd),
    jiraStatus: epic.issue.status,
    productionRollout: productionRolloutForIssue(
      "Epic",
      epic.issue.status,
      children.map((child) => child.issue.status),
    ),
    developmentStart,
    developmentEnd,
    developmentDurationDays: calendarDaysBetween(developmentStart, developmentEnd),
    estimatedDevelopmentHours,
    testingStart,
    testingEnd,
    testingDurationDays: calendarDaysBetween(testingStart, testingEnd),
    estimatedTestingHours,
    actualDevelopmentHours,
    actualTestingHours,
    actualOtherHours,
    totalActualHours: totalActualHours(actualDevelopmentHours, actualTestingHours),
    sprintCount: sprints.length,
    sprintNames: sprints.map((sprint) => sprint.name),
    sprintStarted: sprintStartedName(sprints),
    sprintCompleted: fully ? sprintCompletedName(sprints, latestIso(completionDates)) : sprintCompletedName(sprints, releaseDate),
    carriedOver: sprints.length > 1,
    outcome: epic.outcome,
    outcomeAt: epic.outcomeAt,
    scheduleMark: scheduleMarkFor(epic.outcome, sprints.length),
    productionReleaseDate: epic.outcomeAt ?? releaseDate,
    productionReleaseCompletionDate: fully ? latestIso(completionDates.filter((date) => date && date !== releaseDate)) : null,
    releaseDateSource: releaseDate ? source : null,
    lifecycleDurationDays: calendarDaysBetween(
      earliestIso([developmentStart, testingStart, ...sprints.map((sprint) => sprint.startDate)]),
      latestIso([...(fully ? completionDates : []), releaseDate, testingEnd, developmentEnd]),
    ),
    blockedDurationDays: sumField([
      epic.blockedDurationDays,
      ...children.map((child) => child.blockedDurationDays),
    ]),
    releaseNotes: joinNotes([notes.releaseNotes, ...childRecords.map((child) => child.releaseNotes)]),
    blockerDetails: joinNotes([notes.blockerDetails, ...childRecords.map((child) => child.blockerDetails)]),
    cancellationReason: joinNotes([
      notes.cancellationReason,
      ...childRecords.map((child) => child.cancellationReason),
    ]),
    cancellationDate: earliestIso([epic.cancellationDate, ...children.map((child) => child.cancellationDate)]),
    notes: notes.notes,
    children: childRecords,
  };
};

/**
 * Group this squad's tickets into report rows.
 * An Epic is context only. Its stories, tasks, and bugs are the rows, each with its own status, dates, and hours.
 * A story whose Epic is another squad stays its own row.
 * A subtask is hidden when its parent is also a row in this squad. When the parent is another squad, the subtask stays and its release date is the parent's.
 * @param issues - Issues loaded for this squad, including Epics and their children.
 * @param mode - Which period concept to apply.
 * @param from - Range start, yyyy-MM-dd.
 * @param to - Range end, yyyy-MM-dd.
 * @param overlappingSprintIds - Sprint ids that overlap the range.
 * @param nowIso - Clock for open blocked intervals.
 */
export const buildDeliveryRecords = (
  issues: DeliveryIssueInput[],
  mode: DeliveryMode,
  from: string,
  to: string,
  overlappingSprintIds: ReadonlySet<number>,
  nowIso: string,
  trustKeys?: ReadonlySet<string>,
  excludedIssueTypes: readonly string[] = [],
): DeliveryRecord[] => {
  const byKey = new Map<string, DeliveryIssueInput>();
  for (const issue of issues) {
    if (!issue.key || isExcludedDeliveryTicket(issue.issueType, issue.summary, issue.status, excludedIssueTypes)) continue;
    if (isUntouchedProductBacklog(issue)) continue;
    byKey.set(issue.key, issue);
  }
  const byUpper = new Map([...byKey.values()].map((issue) => [issue.key.trim().toUpperCase(), issue]));
  for (const issue of byKey.values()) {
    if (!isDeliverySubtask(issue) || issue.parentSnapshot !== undefined || !issue.parentKey) continue;
    const parent = byUpper.get(issue.parentKey.trim().toUpperCase());
    if (!parent) continue;
    issue.parentSnapshot = { issueType: parent.issueType, status: parent.status, changelog: parent.changelog };
  }
  const built = new Map<string, BuiltIssue>();
  for (const issue of byKey.values()) {
    if ((issue.issueType ?? "").trim().toLowerCase() === "epic") continue;
    const trust = trustKeys?.has(issue.key) ?? false;
    const item = buildIssue(issue, mode, from, to, overlappingSprintIds, nowIso, trust);
    if (!trust && !includeDeliveryActivity(item)) continue;
    built.set(issue.key, item);
  }
  const parentKeys = new Set([...built.keys()].map((key) => key.toUpperCase()));
  const hiddenSubtasks = [...built.values()]
    .filter((item) => {
      const parentKey = item.issue.parentKey?.trim().toUpperCase() ?? "";
      return isDeliverySubtask(item.issue) && parentKey.length > 0 && parentKeys.has(parentKey);
    })
    .map((item) => item.issue.key);
  for (const key of hiddenSubtasks) built.delete(key);

  const records: DeliveryRecord[] = [];
  for (const item of built.values()) {
    records.push(recordFromBuilt(item, []));
  }
  records.sort(compareDeliveryRecords);
  return records;
};

/**
 * Sprints whose dates overlap the report range.
 * @param sprints - Board sprints.
 * @param from - Range start.
 * @param to - Range end.
 */
export const sprintsOverlappingRange = (
  sprints: DeliveryBoardSprint[],
  from: string,
  to: string,
): DeliveryBoardSprint[] =>
  sprints.filter((sprint) => sprintWindowOverlaps(sprint.startDate, sprint.endDate, from, to));

const shiftMonths = (now: Date, months: number): string => {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  next.setUTCMonth(next.getUTCMonth() - months);
  return next.toISOString().slice(0, 10);
};

const dayKey = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  return match?.[1] ?? null;
};

/**
 * Resolve a preset to an inclusive yyyy-MM-dd range.
 * @param preset - Chosen preset.
 * @param now - Clock.
 * @param customFrom - Custom start, when preset is custom.
 * @param customTo - Custom end, when preset is custom.
 */
export const resolveDeliveryRange = (
  preset: DeliveryPreset,
  now: Date,
  customFrom: string | null,
  customTo: string | null,
): { from: string; to: string } | { error: string } => {
  if (preset === "custom") {
    const from = dayKey(customFrom);
    const to = dayKey(customTo);
    if (!from || !to) return { error: "Choose a start date and an end date." };
    if (from > to) return { error: "The start date has to be on or before the end date." };
    const spanDays = Math.round((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY_MS);
    if (spanDays > 366) return { error: "A custom range can be at most 1 year." };
    return { from, to };
  }
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString().slice(0, 10);
  const months = preset === "last-month" ? 1 : preset === "last-3-months" ? 3 : preset === "last-6-months" ? 6 : 12;
  return { from: shiftMonths(now, months), to };
};

const quotedStatusList = (statuses: readonly string[]): string => statuses.map((status) => `"${status}"`).join(", ");

/**
 * Option ids and labels on a Jira Squad select, including a multi-select.
 * @param fieldValue - The Squad field from a Jira issue, or null when it was not returned.
 * @returns Lower-cased ids and labels, empty when the field is unset.
 */
export const squadFieldTokens = (fieldValue: unknown): string[] => {
  const tokens = new Set<string>();
  const visit = (value: unknown) => {
    if (typeof value === "string" || typeof value === "number") {
      const token = String(value).trim().toLowerCase();
      if (token) tokens.add(token);
      return;
    }
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry);
      return;
    }
    if (!value || typeof value !== "object") return;
    const row = value as { id?: unknown; value?: unknown };
    if (typeof row.id === "string" || typeof row.id === "number") visit(row.id);
    if (typeof row.value === "string") visit(row.value);
  };
  visit(fieldValue);
  return [...tokens];
};

/**
 * Whether the Squad field is this squad.
 * @param fieldValue - Squad field payload.
 * @param squadOptionId - Option id configured for this squad.
 * @returns True or false when the field has a value, null when it is empty or missing.
 */
export const squadFieldMatches = (fieldValue: unknown, squadOptionId: string): boolean | null => {
  const tokens = squadFieldTokens(fieldValue);
  if (tokens.length === 0) return null;
  const expected = squadOptionId.trim().toLowerCase();
  return expected.length > 0 && tokens.includes(expected);
};

/**
 * Keep a ticket when its own Squad field is this squad.
 * A different value is another squad. An empty value is not this squad either.
 * squad-search already required the field in JQL, so a missing payload is kept.
 * @param fieldValue - Squad field payload.
 * @param squadOptionId - Option id configured for this squad.
 * @param source - Where the ticket was found.
 */
export const keepDeliverySquadIssue = (
  fieldValue: unknown,
  squadOptionId: string,
  source: "squad-search" | "parent-check",
): boolean => {
  const match = squadFieldMatches(fieldValue, squadOptionId);
  if (match === false) return false;
  if (match === true) return true;
  return source === "squad-search";
};

/**
 * Keep Backlog and To Do only when the ticket is in a sprint, was in a closed sprint, or already moved through engineering and came back.
 * Other statuses stay. The date range is not part of this clause.
 */
export const deliveryCommitmentJql = (): string =>
  `(status not in ("Backlog", "To Do") OR sprint is not EMPTY OR sprint in closedSprints() OR status WAS IN (${quotedStatusList(SQUAD_DELIVERY_HISTORY_STATUSES)}))`;

/**
 * JQL for backlog tickets whose keys came from a sprint report.
 * Those tickets were in a sprint and may now have an empty sprint field.
 * @param input - Project, squad clause, and issue keys from sprint reports.
 */
export const buildReturnedBacklogJql = (input: {
  projectKey: string;
  squadClause: string;
  keys: string[];
  excludedIssueTypes?: readonly string[];
}): string | null => {
  const projectKey = input.projectKey.trim().toUpperCase();
  const squadClause = input.squadClause.trim();
  const keys = [...new Set(input.keys.map((key) => key.trim().toUpperCase()).filter((key) => /^[A-Z][A-Z0-9]+-\d+$/.test(key)))];
  if (!/^[A-Z][A-Z0-9]+$/.test(projectKey) || !squadClause || keys.length === 0) return null;
  return `project = "${projectKey}" AND key in (${keys.join(", ")}) AND issuetype not in subTaskIssueTypes() AND ${excludedDeliveryTypeJql(input.excludedIssueTypes)} AND ${squadClause} AND status in ("Backlog", "To Do") ORDER BY key ASC`;
};

/**
 * The calendar day after a yyyy-MM-dd date. Used as an exclusive end so the end date itself is included.
 * @param day - Inclusive end date.
 */
export const dayAfter = (day: string): string => {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
};

/**
 * Candidate JQL for the period. Jira search on this site returns nothing for `status CHANGED`,
 * so this finds tickets updated in the dates or sitting in a sprint that overlaps them.
 * The changelog then sets worked and released.
 * @param from - Range start, yyyy-MM-dd.
 * @param to - Range end, yyyy-MM-dd.
 * @param sprintIds - Sprint ids that overlap the range.
 */
export const deliveryOutcomeJql = (from: string, to: string, sprintIds: number[] = []): string => {
  const until = dayAfter(to);
  const terms = [`(updated >= "${from}" AND updated < "${until}")`];
  const ids = [...new Set(sprintIds.filter((id) => Number.isInteger(id) && id > 0))];
  if (ids.length > 0) terms.push(`sprint in (${ids.join(", ")})`);
  return `(${terms.join(" OR ")})`;
};

/**
 * JQL for this squad's issues that may have been worked or released inside the dates.
 * Epics, stories, bugs, tasks, and technical tasks are each their own row. The changelog decides the flags.
 * @param input - Project, squad clause, dates, overlapping sprints, and whether to read parents or subtasks.
 */
export const buildDeliverySearchJql = (input: {
  projectKey: string;
  squadClause: string;
  scope: "parent" | "subtask";
  from: string;
  to: string;
  sprintIds?: number[];
  excludedIssueTypes?: readonly string[];
}): string | null => {
  const projectKey = input.projectKey.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]+$/.test(projectKey)) return null;
  const squadClause = input.squadClause.trim();
  if (!squadClause || !/^\d{4}-\d{2}-\d{2}$/.test(input.from) || !/^\d{4}-\d{2}-\d{2}$/.test(input.to)) return null;
  const typeClause = input.scope === "subtask" ? "issuetype in subTaskIssueTypes()" : "issuetype not in subTaskIssueTypes()";
  return `project = "${projectKey}" AND ${typeClause} AND ${excludedDeliveryTypeJql(input.excludedIssueTypes)} AND ${squadClause} AND ${deliveryOutcomeJql(input.from, input.to, input.sprintIds ?? [])} ORDER BY updated DESC`;
};

/**
 * JQL for tickets still being worked in a sprint that overlaps the dates.
 * Current status is not a final state. The detail pass drops any that reached one inside the dates.
 * @param input - Project, squad clause, and sprint ids that overlap the dates.
 */
export const buildDeliveryStillWorkingJql = (input: {
  projectKey: string;
  squadClause: string;
  sprintIds: number[];
  excludedIssueTypes?: readonly string[];
}): string | null => {
  const projectKey = input.projectKey.trim().toUpperCase();
  const squadClause = input.squadClause.trim();
  const sprintIds = [...new Set(input.sprintIds.filter((id) => Number.isInteger(id) && id > 0))];
  if (!/^[A-Z][A-Z0-9]+$/.test(projectKey) || !squadClause || sprintIds.length === 0) return null;
  return `project = "${projectKey}" AND issuetype not in subTaskIssueTypes() AND ${excludedDeliveryTypeJql(input.excludedIssueTypes)} AND ${squadClause} AND sprint in (${sprintIds.join(", ")}) AND status not in (${quotedStatusList(DELIVERY_OUTCOME_STATUSES)}) ORDER BY updated DESC`;
};

const SPRINT_REPORT_GROUPS = ["issuesNotCompletedInCurrentSprint", "puntedIssues"] as const;

/**
 * Issue keys that were in a sprint and did not finish there.
 * Completed issues are omitted. A later status search keeps only those that are Backlog or To Do now.
 * @param body - Greenhopper sprint report JSON.
 */
export const returnedIssueKeysFromSprintReport = (body: unknown): string[] => {
  if (!body || typeof body !== "object") return [];
  const contents = (body as { contents?: unknown }).contents;
  if (!contents || typeof contents !== "object") return [];
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const group of SPRINT_REPORT_GROUPS) {
    const rows = (contents as Record<string, unknown>)[group];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const raw = row && typeof row === "object" && "key" in row ? row.key : null;
      const key = typeof raw === "string" ? raw.trim().toUpperCase() : "";
      if (!/^[A-Z][A-Z0-9]+-\d+$/.test(key) || seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
};

/**
 * Active and future sprints, plus the most recently ended closed sprints.
 * Older closed sprints are left out so the report does not read every sprint on the board.
 * @param sprints - Sprints listed from the project boards.
 * @param cap - How many closed sprints to keep.
 */
export const sprintsToInspectForBacklog = (
  sprints: DeliveryBoardSprint[],
  cap = SPRINT_HISTORY_CAP,
): { sprints: DeliveryBoardSprint[]; truncated: boolean } => {
  const open = sprints.filter((sprint) => {
    const state = sprint.state.trim().toLowerCase();
    return state === "active" || state === "future";
  });
  const closed = sprints
    .filter((sprint) => sprint.state.trim().toLowerCase() === "closed")
    .slice()
    .sort((left, right) => {
      const leftEnd = left.endDate ? Date.parse(left.endDate) : Number.NaN;
      const rightEnd = right.endDate ? Date.parse(right.endDate) : Number.NaN;
      return (Number.isFinite(rightEnd) ? rightEnd : 0) - (Number.isFinite(leftEnd) ? leftEnd : 0);
    });
  const picked = new Map<number, DeliveryBoardSprint>();
  for (const sprint of [...open, ...closed.slice(0, cap)]) {
    if (!picked.has(sprint.id)) picked.set(sprint.id, sprint);
  }
  return { sprints: [...picked.values()], truncated: closed.length > cap };
};

/**
 * Build the report rows and the summary from issues already read from Jira.
 * @param input - Period, issues, and flags from the fetch.
 */
export const assembleDeliveryReport = (input: {
  mode: DeliveryMode;
  from: string;
  to: string;
  issues: DeliveryIssueInput[];
  stillWorkingIssues?: DeliveryIssueInput[];
  overlappingSprintIds: number[];
  truncated: boolean;
  warnings: string[];
  nowIso: string;
  trustSearchKeys?: string[];
  trustStillWorkingKeys?: string[];
  excludedIssueTypes?: readonly string[];
}): DeliveryReport => {
  const sprintIds = new Set(input.overlappingSprintIds);
  const excludedIssueTypes = input.excludedIssueTypes ?? [];
  const records = buildDeliveryRecords(
    input.issues,
    input.mode,
    input.from,
    input.to,
    sprintIds,
    input.nowIso,
    input.trustSearchKeys ? new Set(input.trustSearchKeys) : undefined,
    excludedIssueTypes,
  );
  const stillWorking = buildDeliveryRecords(
    input.stillWorkingIssues ?? [],
    input.mode,
    input.from,
    input.to,
    sprintIds,
    input.nowIso,
    input.trustStillWorkingKeys ? new Set(input.trustStillWorkingKeys) : undefined,
    excludedIssueTypes,
  );
  const settled = input.trustSearchKeys || input.trustStillWorkingKeys
    ? { records, stillWorking }
    : settleDeliveryRows([...records, ...stillWorking]);
  return {
    mode: input.mode,
    from: input.from,
    to: input.to,
    truncated: input.truncated,
    warnings: input.warnings,
    records: settled.records,
    overlappingSprintIds: input.overlappingSprintIds,
    stillWorking: settled.stillWorking,
    summary: summarizeDeliveryRecords(settled.records, settled.stillWorking.length),
  };
};

/**
 * Keep each qualifying issue once. In-progress rows stay in the main list and are also returned for that count.
 * A row whose flags are still null has not been read yet and stays.
 * Rows that were not worked or released in the period are dropped.
 * @param rows - Candidates after details.
 */
export const settleDeliveryRows = (
  rows: DeliveryRecord[],
  _stillKeys?: ReadonlySet<string>,
): { records: DeliveryRecord[]; stillWorking: DeliveryRecord[] } => {
  const seen = new Set<string>();
  const records: DeliveryRecord[] = [];
  for (const row of rows) {
    if (seen.has(row.key)) continue;
    const undecided = row.workedInPeriod == null && row.releasedInPeriod == null;
    const include = undecided || row.workedInPeriod === true || row.releasedInPeriod === true;
    if (!include) continue;
    seen.add(row.key);
    records.push(row);
  }
  records.sort(compareDeliveryRecords);
  const stillWorking = records.filter((row) => row.inProgressAtPeriodEnd === true);
  return { records, stillWorking };
};

export const DELIVERY_OUTCOME_LABEL: Record<DeliveryOutcome, string> = {
  shipped: "Shipped",
  blocked: "Blocked",
  cancelled: "Cancelled",
  "returned-to-backlog": "Returned to backlog",
  "completed-not-released": "Completed, not released",
  "still-working": "Still working",
};

export const DELIVERY_SCHEDULE_LABEL: Record<DeliveryScheduleMark, string> = {
  "on-time": "On time",
  "carried-over": "Carried over",
};

/**
 * No sprint when Jira has none. Not on production when there is one sprint and the ticket is not fully on production.
 * On time when it has one sprint and is fully on production. Carried over when it has more than one sprint.
 * @param sprintCount - Sprints Jira has on the ticket.
 * @param onProduction - True when the On production column is Fully.
 */
export const sprintScheduleLabel = (
  sprintCount: number,
  onProduction: boolean,
): "On time" | "Carried over" | "No sprint" | "Not on production" => {
  if (sprintCount <= 0) return "No sprint";
  if (sprintCount > 1) return "Carried over";
  return onProduction ? "On time" : "Not on production";
};

/** How the tickets split across the four schedule labels. Each ticket is in exactly one. */
export interface DeliveryScheduleShares {
  carriedOver: number;
  onTime: number;
  notOnProduction: number;
  noSprint: number;
}

/**
 * Count tickets in each schedule label. The four counts add up to the number of tickets.
 * @param records - Tickets already in the report.
 */
export const scheduleShareCounts = (
  records: Array<Pick<DeliveryRecord, "sprintCount" | "productionRollout">>,
): DeliveryScheduleShares => {
  const counts: DeliveryScheduleShares = { carriedOver: 0, onTime: 0, notOnProduction: 0, noSprint: 0 };
  for (const record of records) {
    const label = sprintScheduleLabel(record.sprintCount, record.productionRollout === "fully");
    if (label === "Carried over") counts.carriedOver += 1;
    else if (label === "On time") counts.onTime += 1;
    else if (label === "Not on production") counts.notOnProduction += 1;
    else counts.noSprint += 1;
  }
  return counts;
};

export interface DeliveryCardNumbers {
  total: number;
  worked: number;
  released: number;
  inProgress: number;
  blocked: number;
  cancelled: number;
  carriedOver: number;
  onTime: number;
  notOnProduction: number;
  noSprint: number;
  sprints: number;
  estimatedDevHours: number | null;
  estimatedTestHours: number | null;
  totalEstimatedHours: number | null;
}

/**
 * Share of the ticket total, for example 42% or 33.3%. Zero when the total is empty.
 * @param count - Tickets in this card.
 * @param total - Tickets in the report.
 */
export const shareOfTotal = (count: number, total: number): string => {
  if (total <= 0) return "0%";
  const percent = Math.round((count / total) * 1000) / 10;
  return `${Number.isInteger(percent) ? percent : percent.toFixed(1)}%`;
};

/**
 * The numbers shown on the delivery cards, counted from these rows.
 * @param records - Tickets in the report.
 * @param summary - Hour and sprint totals for those tickets.
 */
export const deliveryCardNumbers = (records: DeliveryRecord[], summary: DeliverySummary): DeliveryCardNumbers => ({
  total: records.length,
  worked: records.filter((record) => record.workedInPeriod === true).length,
  released: records.filter((record) => record.releasedInPeriod === true).length,
  inProgress: records.filter((record) => record.inProgressAtPeriodEnd === true).length,
  blocked: records.filter((record) => record.deliveryStatus === "blocked").length,
  cancelled: records.filter((record) => record.deliveryStatus === "cancelled").length,
  ...scheduleShareCounts(records),
  sprints: summary.sprintCount,
  estimatedDevHours: summary.totalEstimatedDevelopmentHours,
  estimatedTestHours: summary.totalEstimatedTestingHours,
  totalEstimatedHours: addHours(summary.totalEstimatedDevelopmentHours, summary.totalEstimatedTestingHours),
});

const RELEASE_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/**
 * Release day as shown in the table and the spreadsheet, for example 02 Dec 2026.
 * Uses the calendar day on the timestamp, so a timezone offset does not move it.
 * @param value - Release timestamp from the ticket, or null when there is none.
 */
export const formatDeliveryReleaseDate = (value: string | null | undefined): string => {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return "-";
  const month = RELEASE_MONTHS[Number(match[2]) - 1];
  if (!month) return "-";
  return `${match[3]} ${month} ${match[1]}`;
};

export const DELIVERY_STATUS_LABEL: Record<DeliveryStatus, string> = {
  "fully-released": "Fully released",
  "partially-released": "Partially released",
  "completed-not-released": "Completed, not released",
  "in-progress": "In progress",
  backlog: "Backlog",
  "no-status": "No status",
  other: "Other status",
  blocked: "Blocked",
  cancelled: "Cancelled",
};

export const WORKED_PERIOD_HELP =
  "Worked in this period: the squad touched this item between these dates. It was in a sprint that overlaps the dates, its status changed, or someone logged time. The row stays either way.";

export const RELEASED_PERIOD_HELP =
  "Released in this period: this parent story moved to Production, Done, or Released between these dates. Subtask status does not count. The row stays either way.";

export interface DeliveryDetailPatch {
  key: string;
  deliveryStatus: DeliveryStatus;
  releaseStatus: ReleaseStatus;
  jiraStatus: string;
  workedInPeriod: boolean;
  releasedInPeriod: boolean;
  completedInPeriod: boolean;
  createdInPeriod: boolean;
  completedNotReleased: boolean;
  inProgressAtPeriodEnd: boolean;
  actualDevelopmentHours: number | null;
  actualTestingHours: number | null;
  actualOtherHours: number | null;
  totalActualHours: number | null;
  developmentStart: string | null;
  developmentEnd: string | null;
  developmentDurationDays: number | null;
  testingStart: string | null;
  testingEnd: string | null;
  testingDurationDays: number | null;
  sprintCount: number;
  sprintNames: string[];
  estimatedDevelopmentHours: number | null;
  estimatedTestingHours: number | null;
  sprintStarted: string | null;
  sprintCompleted: string | null;
  carriedOver: boolean;
  outcome: DeliveryOutcome | null;
  outcomeAt: string | null;
  scheduleMark: DeliveryScheduleMark | null;
  productionRollout: ProductionRollout;
  productionReleaseDate: string | null;
  productionReleaseCompletionDate: string | null;
  releaseDateSource: ReleaseDateSource | null;
  lifecycleDurationDays: number | null;
  blockedDurationDays: number | null;
  releaseNotes: string | null;
  blockerDetails: string | null;
  cancellationReason: string | null;
  cancellationDate: string | null;
  notes: string | null;
}

/**
 * Hours and dates for one issue after its changelog and worklogs have been read.
 * @param issue - Enriched parent issue.
 * @param from - Range start.
 * @param to - Range end.
 * @param nowIso - Clock for an open blocked interval.
 */
export const detailPatchFromIssue = (
  issue: DeliveryIssueInput,
  from: string,
  to: string,
  nowIso: string,
  overlappingSprintIds: ReadonlySet<number> = new Set(),
  childStatuses: ProductionRolloutChild[] = [],
  family: ChildEstimate[] = [],
): DeliveryDetailPatch => {
  const built = buildIssue(issue, "worked", from, to, overlappingSprintIds, nowIso, true);
  const record = recordFromBuilt(built, []);
  if ((issue.issueType ?? "").trim().toLowerCase() === "epic") {
    record.productionRollout = productionRolloutForIssue(issue.issueType, issue.status, childStatuses);
  }
  if (family.length > 0) {
    const rolled = estimateHoursFromChildren(family, issue.key);
    record.estimatedDevelopmentHours = rolled.development;
    record.estimatedTestingHours = rolled.testing;
  }
  return {
    key: record.key,
    deliveryStatus: record.deliveryStatus,
    releaseStatus: record.releaseStatus,
    jiraStatus: record.jiraStatus,
    workedInPeriod: record.workedInPeriod === true,
    releasedInPeriod: record.releasedInPeriod === true,
    completedInPeriod: record.completedInPeriod === true,
    createdInPeriod: record.createdInPeriod === true,
    completedNotReleased: record.completedNotReleased === true,
    inProgressAtPeriodEnd: record.inProgressAtPeriodEnd === true,
    actualDevelopmentHours: record.actualDevelopmentHours,
    actualTestingHours: record.actualTestingHours,
    actualOtherHours: record.actualOtherHours,
    totalActualHours: record.totalActualHours,
    developmentStart: record.developmentStart,
    developmentEnd: record.developmentEnd,
    developmentDurationDays: record.developmentDurationDays,
    testingStart: record.testingStart,
    testingEnd: record.testingEnd,
    testingDurationDays: record.testingDurationDays,
    sprintCount: record.sprintCount,
    sprintNames: record.sprintNames,
    estimatedDevelopmentHours: record.estimatedDevelopmentHours,
    estimatedTestingHours: record.estimatedTestingHours,
    sprintStarted: record.sprintStarted,
    sprintCompleted: record.sprintCompleted,
    carriedOver: record.carriedOver,
    outcome: record.outcome,
    outcomeAt: record.outcomeAt,
    scheduleMark: record.scheduleMark,
    productionRollout: record.productionRollout ?? "not-on-production",
    productionReleaseDate: record.productionReleaseDate,
    productionReleaseCompletionDate: record.productionReleaseCompletionDate,
    releaseDateSource: record.releaseDateSource,
    lifecycleDurationDays: record.lifecycleDurationDays,
    blockedDurationDays: record.blockedDurationDays,
    releaseNotes: record.releaseNotes,
    blockerDetails: record.blockerDetails,
    cancellationReason: record.cancellationReason,
    cancellationDate: record.cancellationDate,
    notes: record.notes,
  };
};

/**
 * Yes if any known flag is yes. Null while any contributing row is still loading.
 * @param values - Flags from the row and its children.
 */
const rollPeriodFlag = (values: Array<boolean | null | undefined>): boolean | null => {
  if (values.some((value) => value === true)) return true;
  if (values.some((value) => value == null)) return null;
  return false;
};

const patchOnto = <T extends { key: string }>(row: T, patch: DeliveryDetailPatch | undefined): T => {
  if (!patch) return row;
  return { ...row, ...patch, key: row.key };
};

/**
 * Merge a batch of Jira detail into the list rows and rebuild the summary.
 * Epic hours are the children plus the Epic's own patch, once.
 * @param records - Rows already on screen.
 * @param patches - One batch of issue details.
 */
export const applyDeliveryDetails = (
  records: DeliveryRecord[],
  patches: DeliveryDetailPatch[],
): { records: DeliveryRecord[]; summary: DeliverySummary } => {
  const byKey = new Map(patches.map((patch) => [patch.key, patch]));
  const next = records.map((record) => {
    const children = record.children.map((child) => patchOnto(child, byKey.get(child.key)));
    const own = byKey.get(record.key);
    if (children.length === 0) {
      return own ? { ...record, ...own, children } : record;
    }
    const actualDevelopmentHours = sumField([
      own?.actualDevelopmentHours ?? null,
      ...children.map((child) => child.actualDevelopmentHours),
    ]);
    const actualTestingHours = sumField([
      own?.actualTestingHours ?? null,
      ...children.map((child) => child.actualTestingHours),
    ]);
    const actualOtherHours = sumField([
      own?.actualOtherHours ?? null,
      ...children.map((child) => child.actualOtherHours),
    ]);
    const timeline = own
      ? {
          developmentStart: own.developmentStart,
          developmentEnd: own.developmentEnd,
          developmentDurationDays: own.developmentDurationDays,
          testingStart: own.testingStart,
          testingEnd: own.testingEnd,
          testingDurationDays: own.testingDurationDays,
          sprintCount: Math.max(record.sprintCount, own.sprintCount),
          sprintNames: own.sprintNames.length > 0 ? own.sprintNames : record.sprintNames,
          sprintStarted: own.sprintStarted ?? record.sprintStarted,
          sprintCompleted: own.sprintCompleted ?? record.sprintCompleted,
          carriedOver: own.carriedOver || record.carriedOver,
          productionReleaseDate: own.productionReleaseDate ?? record.productionReleaseDate,
          productionReleaseCompletionDate: own.productionReleaseCompletionDate ?? record.productionReleaseCompletionDate,
          releaseDateSource: own.releaseDateSource ?? record.releaseDateSource,
          lifecycleDurationDays: own.lifecycleDurationDays ?? record.lifecycleDurationDays,
          blockedDurationDays: own.blockedDurationDays ?? record.blockedDurationDays,
          releaseNotes: own.releaseNotes ?? record.releaseNotes,
          blockerDetails: own.blockerDetails ?? record.blockerDetails,
          cancellationReason: own.cancellationReason ?? record.cancellationReason,
          cancellationDate: own.cancellationDate ?? record.cancellationDate,
          notes: own.notes ?? record.notes,
          jiraStatus: own.jiraStatus || record.jiraStatus,
        }
      : {};
    return {
      ...record,
      ...timeline,
      children,
      workedInPeriod: rollPeriodFlag([own?.workedInPeriod, ...children.map((child) => child.workedInPeriod)]),
      releasedInPeriod: rollPeriodFlag([own?.releasedInPeriod, ...children.map((child) => child.releasedInPeriod)]),
      actualDevelopmentHours,
      actualTestingHours,
      actualOtherHours,
      totalActualHours: totalActualHours(actualDevelopmentHours, actualTestingHours),
    };
  });
  return { records: next, summary: summarizeDeliveryRecords(next) };
};

export const RELEASE_STATUS_LABEL: Record<ReleaseStatus, string> = {
  "fully-released": "Fully released",
  "partially-released": "Partially released",
  "not-released": "Not released",
};
