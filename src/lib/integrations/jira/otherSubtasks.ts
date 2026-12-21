/**
 * Jira sub-tasks without an [FE]/[BE]/[Android]/[IOS] tag (e.g. "[QC] Test cases", "Design review").
 * Pull keeps them so the story's sub-task list shows every child Jira has; they are never counted in hours and
 * never pushed. Browser-safe (no Jira calls).
 */
import type { JiraOtherSubtaskRef } from "./types";

/** Most "other" sub-tasks kept per story (a story with more is listed up to this many). */
export const MAX_OTHER_SUBTASKS = 100;
const MAX_SUMMARY_LENGTH = 300;

/**
 * Clean a stored or posted list of other sub-tasks: keeps entries with a key, drops duplicates, trims text.
 * @param value - Anything read from the DB or a request body.
 * @returns The list (possibly empty), or undefined when the value is not a list (left out by an older client).
 */
export const normalizeOtherSubtasks = (value: unknown): JiraOtherSubtaskRef[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const refs: JiraOtherSubtaskRef[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const key = typeof record.key === "string" ? record.key.trim() : "";
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const summary = typeof record.summary === "string" ? record.summary.trim().slice(0, MAX_SUMMARY_LENGTH) : "";
    const status = typeof record.status === "string" ? record.status.trim() : "";
    refs.push({ key, summary, ...(status ? { status } : {}) });
    if (refs.length >= MAX_OTHER_SUBTASKS) break;
  }
  return refs;
};

/**
 * Short chip text for an other sub-task: the leading [TAG] ("QC"), else the summary's first words, else the key.
 * @param ref - One other sub-task.
 */
export const otherSubtaskShortLabel = (ref: Pick<JiraOtherSubtaskRef, "key" | "summary">): string => {
  const summary = ref.summary.trim();
  const tag = /^\[([^\]]{1,16})\]/.exec(summary)?.[1]?.trim();
  if (tag) return tag;
  if (!summary) return ref.key;
  return summary.length > 18 ? `${summary.slice(0, 17).trimEnd()}…` : summary;
};
