/** Jira status sets and the rules that map a status or issue type to a delivery status, release status, or outcome. */

import { behavesLikeStatus } from "@/lib/scheduler/taskStatus";
import type { DeliveryIssueInput, DeliveryOutcome, DeliveryStatus, ReleaseStatus } from "./types";

export const RELEASED_STATUSES = new Set(["production", "done", "released"]);
export const CANCELLED_STATUSES = new Set(["cancelled", "canceled", "discoped"]);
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
export const KNOWN_IN_PROGRESS = new Set([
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

export const DEV_START = new Set(["in progress"]);
export const DEV_END = new Set([
  "ready for review",
  "initial review",
  "final review",
  "ready for testing",
  "testing",
  "pending bug fixes",
]);
export const TEST_START = new Set(["ready for testing", "testing", "pending bug fixes"]);
export const TEST_END = new Set([
  "uat",
  "staging",
  "ready for production",
  "production",
  "done",
  "released",
]);

/**
 * Product-team statuses are left out of the delivery list. Backlog and To Do stay.
 * @param status - Parent ticket status.
 */
export const isProductTeamStatus = (status: string | null | undefined): boolean =>
  PRODUCT_TEAM_STATUSES.has(normalizeStatus(status));

/**
 * Normalize a Jira status name for comparisons.
 * A status from the saved status list (board settings) counts as the built-in status it behaves like,
 * so an added or renamed status is grouped the same way here as on the dashboard.
 * @param status - Status label from Jira.
 * @returns Lower-case trimmed status, or an empty string.
 */
export const normalizeStatus = (status: string | null | undefined): string => {
  const trimmed = status?.trim() ?? "";
  return trimmed ? behavesLikeStatus(trimmed).trim().toLowerCase() : "";
};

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

export const DONE_STATUSES = new Set(["done", "completed"]);
export const PRODUCTION_STATUSES = new Set(["production", "released"]);
export const CLOSED_STATUS = "closed";

/** Production, Released, and Closed all mean the ticket is on production. */
export const isShippedStatus = (status: string): boolean => PRODUCTION_STATUSES.has(status) || status === CLOSED_STATUS;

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

export const WAITING_RELEASE_STATUSES = new Set(["ready for production", "staging"]);
