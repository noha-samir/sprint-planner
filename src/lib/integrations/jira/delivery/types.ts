/** Shared types for the delivery report: inputs read from Jira, report rows, summary, card numbers, and detail patches. */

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

export interface DeliveryChangelogItem {
  created: string;
  toStatus: string | null;
  fromStatus?: string | null;
}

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
  /** J-2: the actual hours fields (shared Jira hours settings); absent or null when not read. */
  actualDevelopmentHours?: number | null;
  actualTestingHours?: number | null;
  actualReviewHours?: number | null;
  changelog: DeliveryChangelogItem[];
  /** Changelog timestamps used to decide whether work happened in the period. */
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
  sprintCount: number;
  sprintNames: string[];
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
  /** Actual hours from Jira (own field, else the sum of this squad's children). Null when empty or not set up. */
  actualDevelopmentHours: number | null;
  actualTestingHours: number | null;
  actualReviewHours: number | null;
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
  totalActualReviewHours: number | null;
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
  /** Expected review hours as a percentage of the development estimate. Absent on older reports (then the default). */
  reviewEstimatePercent?: number;
}

export interface ReleaseMatch {
  matched: boolean;
  releaseDate: string | null;
  releaseCompletionDate: string | null;
  source: ReleaseDateSource | null;
}

export type ProductionRollout = "fully" | "partially" | "not-on-production";

/** A child status string, or a child with its issue type so Done can count for Bug, Task, and Technical Task. */
export type ProductionRolloutChild = string | { status?: string | null; issueType?: string | null };

export type ChildEstimate = {
  key: string;
  parentKey: string | null;
  development: number | null;
  testing: number | null;
  developmentActual?: number | null;
  testingActual?: number | null;
  review?: number | null;
};

/** One ticket's hours after the roll-up from its children: estimates and actuals. */
export type RolledHours = {
  development: number | null;
  testing: number | null;
  developmentActual: number | null;
  testingActual: number | null;
  review: number | null;
};

/** Jira field ids the report reads hours from ("" = not set, read as empty). */
export type DeliveryHoursFieldIds = {
  developmentEstimate: string;
  testingEstimate: string;
  developmentActual: string;
  testingActual: string;
  reviewTime: string;
};

/** How the tickets split across the four schedule labels. Each ticket is in exactly one. */
export interface DeliveryScheduleShares {
  carriedOver: number;
  onTime: number;
  notOnProduction: number;
  noSprint: number;
}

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
  /** Expected review: the review percentage of the development estimate. */
  estimatedReviewHours?: number | null;
  /** Dev + test + expected review. */
  totalEstimatedHours: number | null;
  actualDevHours?: number | null;
  actualTestHours?: number | null;
  actualReviewHours?: number | null;
  /** Dev + test + review actual. */
  totalActualHours?: number | null;
}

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
  actualDevelopmentHours: number | null;
  actualTestingHours: number | null;
  actualReviewHours: number | null;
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
