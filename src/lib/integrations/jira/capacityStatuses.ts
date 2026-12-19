/** Statuses whose work counts on the Capacity page (Jira issues and planner stories alike). */

/** Top-level issue keys (a sub-task counts for its parent) with development or testing hours in Jira. */
export type JiraStoryKeys = { development: string[]; testing: string[] };

/** Statuses whose issues count (compared without case, spaces or dashes). */
export const CAPACITY_COUNTED_STATUSES = [
  "Ready for Development",
  "To Do",
  "In Progress",
  "Ready for Review",
  "In Review",
  "Initial Review",
  "Final Review",
  "Staging",
  "Ready for Testing",
  "Testing",
  "UAT",
  "Ready for Production",
  "Production",
] as const;

const statusKey = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, "");
const COUNTED = new Set<string>(CAPACITY_COUNTED_STATUSES.map(statusKey));

/** True when the status name is one of the counted statuses. */
export const isCountedCapacityStatus = (name: string | null | undefined): boolean => COUNTED.has(statusKey(name ?? ""));
