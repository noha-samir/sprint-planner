/** Issue type labels and the sort orders used for delivery report rows. */

import type { DeliveryRecord, ProductionRollout } from "./types";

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
