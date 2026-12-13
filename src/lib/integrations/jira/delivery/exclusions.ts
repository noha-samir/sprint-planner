/** Tickets left out of the delivery list: automation, design, and saved excluded issue types. */

import { normalizeStatus } from "./statuses";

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
