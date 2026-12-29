/**
 * Tracker helpers that are safe in the browser: story-link parsing, sync tags and pending changes,
 * sprint filters, comment text, bulk push/pull messages, and the delivery report rules.
 * Code outside the tracker folder imports these from here, never from a tracker module, so
 * switching tools only changes what this file re-exports. Jira is the implementation today.
 */
export {
  appendSummaryGroups,
  buildBulkSummaryResult,
  emphasizeMessage,
  isActionFailureMessage,
  withStoryLinks,
} from "@/lib/integrations/jira/bulkNotificationFormat";
export type {
  BulkNotificationSummary,
  BulkSummaryResult,
  NotificationGroup,
  TextSegment,
} from "@/lib/integrations/jira/bulkNotificationFormat";
export { bulkPullHasActionErrors, formatBulkPullConfirmMessage, formatBulkPullSummaryModel, withDiscoverWarning } from "@/lib/integrations/jira/bulkPullMessages";
export type { BulkPullTaskResult } from "@/lib/integrations/jira/bulkPullMessages";
export { bulkSyncHasActionErrors, formatBulkSyncConfirmMessage, formatBulkSyncSummaryModel } from "@/lib/integrations/jira/bulkSyncMessages";
export type { BulkSyncTaskResult } from "@/lib/integrations/jira/bulkSyncMessages";
export type { JiraIssueComment, JiraIssueCommentList } from "@/lib/integrations/jira/comments";
export { JIRA_COMMENT_MAX_CHARS, JIRA_COMMENT_MAX_MENTIONS, findActiveMentionQuery, formatCommentTime, mentionsUsedInText, splitTextByMentions, uniqueMentions } from "@/lib/integrations/jira/commentText";
export { CAPACITY_COUNTED_STATUSES, isCountedCapacityStatus } from "@/lib/integrations/jira/capacityStatuses";
export type { JiraStoryKeys } from "@/lib/integrations/jira/capacityStatuses";
export type { JiraApiCredentials } from "@/lib/integrations/jira/credentials";
export { DELIVERY_ACTUAL_NOTE, DELIVERY_DURATION_NOTE, DELIVERY_ESTIMATE_NOTE, PRODUCTION_ROLLOUT_LABEL, actualTotalHours, addHours, applyDeliveryDetails, compareDeliveryList, compareDeliveryRecords, expectedReviewHours, expectedTotalHours, formatDeliveryReleaseDate, hoursOverEstimate, hoursOverEstimateText, reviewPercentOf, scheduleShareCounts, settleDeliveryRows, shareOfTotal, sprintScheduleLabel, summarizeDeliveryRecords } from "@/lib/integrations/jira/deliveryReport";
export type { DeliveryDetailPatch, DeliveryMode, DeliveryPreset, DeliveryRecord, DeliveryReport } from "@/lib/integrations/jira/deliveryReport";
export type { DiscoveredEmStory } from "@/lib/integrations/jira/discoverEmStories";
export { buildJiraIssueBrowseUrl, isJiraStoryLink, parseJiraIssueKey, projectKeyFromIssueKey } from "@/lib/integrations/jira/issueKey";
export type { PushProblem } from "@/lib/integrations/jira/pushCheck";
export type { JiraIssuePreview } from "@/lib/integrations/jira/issuePreview";
export { DEFAULT_PLANNER_ISSUE_TYPE, PLANNER_ISSUE_TYPES, STANDALONE_TASK_ISSUE_TYPES } from "@/lib/integrations/jira/issueTypes";
export type { PlannerIssueType } from "@/lib/integrations/jira/issueTypes";
export { listBoardOpenSprints, partitionJiraSprintAdd, partitionJiraSprintClear, taskMatchesJiraSprintFilter } from "@/lib/integrations/jira/jiraSprint";
export type { JiraSprintFilter, OpenJiraSprint } from "@/lib/integrations/jira/jiraSprint";
export { JIRA_NEEDS_PUSH_TAG, JIRA_SYNC_ADDED_TAG, withoutLegacyNeedsPushTag } from "@/lib/integrations/jira/jiraSyncTag";
export type { MentionSuggestion } from "@/lib/integrations/jira/mentionUsers";
export type { RemoteChangedTask } from "@/lib/integrations/jira/remoteChanges";
export { formatJiraStatusJumpWarning, jiraStatusJump } from "@/lib/integrations/jira/statusWalk";
export { markSubtasksDone, subtaskFinalCandidates } from "@/lib/integrations/jira/subtaskDone";
export { buildSubtaskStatusChips, countJiraSubtasks } from "@/lib/integrations/jira/subtaskStatusChips";
export { PULL_SUGGEST_INTERVAL_MS, storiesSafeToSuggestPull, tasksEligibleForPullSuggestion, tasksForSuggestedPull } from "@/lib/integrations/jira/suggestPull";
export type { PullSuggestStory } from "@/lib/integrations/jira/suggestPull";
export { buildJiraSyncedFields, buildRevertToJiraPatch, formatRevertToJiraHint, listJiraPendingChanges, normalizeJiraSyncedFields } from "@/lib/integrations/jira/syncedFields";
export { normalizeOtherSubtasks } from "@/lib/integrations/jira/otherSubtasks";
export type { JiraPendingChange } from "@/lib/integrations/jira/syncedFields";
export { isTaskEligibleForJiraPull, isTaskEligibleForJiraSync, listBulkSyncLeftOutStories, resolveTaskForJiraSync } from "@/lib/integrations/jira/syncEligibility";
export type { BulkSyncLeftOutStory } from "@/lib/integrations/jira/syncEligibility";
export { defaultParentStoryFieldIds, defaultSquadJiraConfig } from "@/lib/integrations/jira/types";
export type { SquadJiraConfig } from "@/lib/integrations/jira/types";
export type { JiraUserRef } from "@/lib/integrations/jira/userSearch";
