export type ResourceType = "FE" | "BE" | "MO" | "QC" | "PM" | "OtherSquad";
export type ResourceOwnershipMode = "fullyMine" | "shared";

/** Jira workflow status name (e.g. "To Do", "In Progress", "Testing"). */
export type TaskWorkflowStatus = string;

export type TaskReplanStep = "Start" | "FE" | "Integration" | "QC" | "Buffer";

/** Product flag appended to Android/IOS Jira subtask summaries. */
/** "none", or the id of a mobile app from the shared board settings. */
export type MobileAppFlag = string;

export interface Task {
  id: string;
  storyName: string;
  storyLink: string;
  tags?: string[];
  taskNotes?: string;
  poPriority: number | null;
  feDevs: string[];
  feHours: number;
  beDevs: string[];
  beHours: number;
  androidDevs: string[];
  androidHours: number;
  iosDevs: string[];
  iosHours: number;
  /** When false, iOS hours/assignees are ignored for schedule and Jira. */
  needsIos: boolean;
  /** Mobile app marker (board settings app id) for mobile Jira subtask titles. */
  mobileApp?: MobileAppFlag;
  /** Optional calendar date (yyyy-MM-dd) when Mobile may start; null = sprint epoch like FE/BE. */
  moStartDate?: string | null;
  integrationHours: number;
  integrationFlags?: {
    needsDevOps: boolean;
    needsCdc: boolean;
    needsDbSync: boolean;
    needsOtherSquad: boolean;
    needsThirdParty: boolean;
  };
  qcs: string[];
  qcHours: number;
  /** Product managers assigned to this story (roster type PM). */
  productManagers?: string[];
  /** Slack after QC before release (working hours, calendar-aware). */
  bufferHours?: number;
  /** Optional checkpoint used by Mark Progress Now to keep only remaining phases. */
  replanFromStep?: TaskReplanStep | null;
  carryToNextSprint?: boolean;
  /** Set at Start New Sprint for stories kept from the previous current sprint. */
  carriedFromPreviousSprint?: boolean;
  /** EM-confirmed remaining role hours for utilization (Start New Sprint wizard). */
  remainingFeHours?: number | null;
  remainingBeHours?: number | null;
  remainingAndroidHours?: number | null;
  remainingIosHours?: number | null;
  remainingQcHours?: number | null;
  remainingIntegrationHours?: number | null;
  remainingBufferHours?: number | null;
  /** Stories with the same group name release together (latest date in the group). */
  releaseGroup?: string | null;
  status: TaskWorkflowStatus;
  /** Jira issue type label e.g. "Story", "Bug", "Task", "Technical Task". */
  issueType?: string;
  /** True when the Jira story assignee is the squad's Engineering Manager. */
  isEmStory?: boolean;
  /** True when the Jira story assignee is one of this squad’s Product Managers. */
  isPmStory?: boolean;
  /** Assignee of the Jira issue itself (roster name when mapped, else Jira display name); set on Pull. */
  jiraAssigneeName?: string | null;
  /** Jira sprint id from the last pull. Null when unread or when the issue has no sprint. */
  jiraSprintId?: number | null;
  /** Jira sprint name from the last pull. */
  jiraSprintName?: string | null;
  /**
   * Jira sprint membership from the last pull.
   * Null means unread. `none` means Jira confirmed the issue is in the backlog.
   */
  jiraSprintState?: "active" | "future" | "closed" | "none" | null;
  /** Sync metadata after pushing subtasks to Jira. */
  jira?: {
    parentIssueKey: string;
    lastPushedAt: string | null;
    lastPulledAt?: string | null;
    subtasks: Array<{
      key: string;
      role: "fe" | "be" | "android" | "ios";
      assigneeName: string;
      hours: number;
      /** Jira status name from the last pull/push; undefined when not known yet. */
      status?: string;
    }>;
    /** Sub-tasks without an [FE]/[BE]/[Android]/[IOS] tag: listed only, never counted or pushed. */
    otherSubtasks?: Array<{ key: string; summary: string; status?: string }>;
    /** Push-relevant values as Jira held them after the last pull/push; undefined = never baselined. */
    syncedFields?: JiraSyncedFields;
  };
}

/**
 * Snapshot of the story values that Push sends to Jira (names trimmed + sorted, iOS only when Needs iOS).
 * Compared with the live task to show "Needs push".
 */
export interface JiraSyncedFields {
  storyName: string;
  status: string;
  feHours: number;
  beHours: number;
  androidHours: number;
  iosHours: number;
  qcHours: number;
  feDevs: string[];
  beDevs: string[];
  androidDevs: string[];
  iosDevs: string[];
  /** Primary QC (the only one Push writes to the QC Engineer field). */
  qcEngineer: string;
  /** Primary PM (the only one Push writes to the Product Manager field). */
  productManager: string;
}

export interface Resource {
  name: string;
  /** Short label shown on the dashboard; `name` is display only once jiraAccountId is set. */
  nickname?: string;
  type: ResourceType;
  /** Ownership mode for sprint allocation between this squad and other squads. */
  ownershipMode?: ResourceOwnershipMode;
  /** Explicit hours assigned to this squad when shared; ignored when fullyMine. */
  ourSquadHours?: number;
  /** Sprint capacity for this member (hours), 0 up to the sprint's total hours (hours per day × working days). Falls back to nominal sprint hours when unset. */
  capacityHours?: number;
  /** Stable person key (same as User.jiraAccountId). Capacity is membership of that person. */
  jiraAccountId?: string;
}

export type ReleaseStrategy = "earliestStoriesFirst" | "latestReleaseOnly";

/**
 * Which milestone lands on the last working day before the weekend ("Thursday" for a Friday–Saturday weekend;
 * the name is kept because it is stored in schedule snapshots). UAT and production can differ after the cutoff rule.
 */
export type ThursdayReleaseScope = "none" | "uat" | "production" | "both";

/**
 * Chip text for a release on the last working day before the weekend, or null when nothing lands on it.
 * @param dayName - That weekday's name (see `weekdayName(lastWorkingWeekday(config))`).
 */
export function thursdayReleaseChipLabel(scope: ThursdayReleaseScope, dayName = "Thursday"): string | null {
  switch (scope) {
    case "uat":
      return `${dayName} · UAT`;
    case "production":
      return `${dayName} · Production`;
    case "both":
      return `${dayName} · UAT & Prod`;
    default:
      return null;
  }
}

export interface Config {
  sprintStartDate: string;
  /**
   * Anchor date for planning (normally the sprint start). The sprint's planning day is non-working: inside the sprint
   * only the first 14-day cycle day from this anchor; after the sprint window, every 14th day.
   */
  planningSunday: string;
  extraHolidays: string[];
  hoursPerDay: number;
  sprintWorkingDays: number;
  /**
   * When set (yyyy-MM-dd), the sprint window uses slot days from start through this date
   * instead of the normal sprintWorkingDays count.
   */
  sprintEndDate?: string | null;
  theme: "ocean" | "sunset" | "forest";
  /** First productive hour of the workday (local), e.g. 11 after meetings. */
  workdayStartHour?: number;
  /** Weekend days (0 = Sunday … 6 = Saturday); Friday and Saturday when unset. */
  weekendDays?: number[];
  /** Hour after which a production release moves to the next working day; 16 when unset. */
  releaseCutoffHour?: number;
  /** Hour of a production release moved past the cutoff; 10 when unset. */
  nextDayReleaseHour?: number;
  /** When set, scheduling uses this instant (ISO) as the availability epoch. */
  replanAsOf?: string | null;
  /**
   * Ordering objective for stories without explicit PO priority.
   * earliestStoriesFirst: minimize last release time, then front-load releases when tied.
   * latestReleaseOnly: legacy behavior — only minimize last release time.
   */
  releaseStrategy?: ReleaseStrategy;
  /**
   * Vacation dates (yyyy-MM-dd) keyed by roster name (borrowed people: their home squad's).
   * Kept off the saved sprint calendar.
   */
  personOffDays?: Record<string, string[]>;
  /** Hours of home people assigned on other squads. Not saved with the sprint calendar. */
  personLentHours?: Record<string, number>;
  /** Roster names borrowed from another squad. Their home squad's days off are applied here too. */
  borrowedPeople?: string[];
  /**
   * Story-work hours per sprint day (yyyy-MM-dd) keyed by roster name: the day's hours minus that person's reserved
   * activities. Days not listed use the full hours per day. Not saved with the sprint calendar.
   */
  personStoryHours?: Record<string, Record<string, number>>;
  /** One person's story-work hours per day (set by configForPerson from personStoryHours). */
  storyHoursByDay?: Record<string, number>;
}

export interface ScheduledBlock {
  resourceName: string;
  start: Date;
  end: Date;
  hours: number;
}

export interface ScheduledTask {
  id: string;
  storyName: string;
  storyLink: string;
  poPriority: number | null;
  status: TaskWorkflowStatus;
  feBlocks: ScheduledBlock[];
  beBlocks: ScheduledBlock[];
  androidBlocks: ScheduledBlock[];
  iosBlocks: ScheduledBlock[];
  feStart: Date | null;
  feEnd: Date | null;
  beStart: Date | null;
  beEnd: Date | null;
  androidStart: Date | null;
  androidEnd: Date | null;
  iosStart: Date | null;
  iosEnd: Date | null;
  devEnd: Date | null;
  integrationStart: Date | null;
  integrationEnd: Date | null;
  qcBlocks: ScheduledBlock[];
  qcStart: Date | null;
  qcEnd: Date | null;
  bufferStart: Date | null;
  bufferEnd: Date | null;
  uatReleaseDate: Date | null;
  productionReleaseDate: Date | null;
  releaseDate: Date | null;
  /** True if either UAT or production (or both) is scheduled on a Thursday. */
  isThursdayRelease: boolean;
  thursdayReleaseScope: ThursdayReleaseScope;
  isOverflow: boolean;
  releaseGroup: string | null;
}

export interface ScheduleResult {
  tasks: ScheduledTask[];
  sprintEndDate: Date;
}
