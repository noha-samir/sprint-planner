/**
 * Compare sprint archives by content, so the same board is never archived twice in a row
 * (for example when Start New Sprint is retried after its board save failed).
 */

/**
 * JSON text with object keys sorted at every level. Postgres `jsonb` does not keep key order,
 * so plain `JSON.stringify` cannot compare a stored snapshot with a new one.
 * @param value - Any JSON-compatible value.
 * @returns A stable string for equality checks.
 */
export const stableStringify = (value: unknown): string => {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item ?? null)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`);
  return `{${entries.join(",")}}`;
};

export type ArchiveContent = {
  sprintStartDate: string;
  tasks: unknown;
  resources: unknown;
  config: unknown;
};

/**
 * True when two archives hold the same sprint, tasks, people and settings.
 * @param stored - The latest archive already saved for the squad.
 * @param next - The archive about to be saved.
 */
export const isSameArchive = (stored: ArchiveContent, next: ArchiveContent): boolean =>
  stored.sprintStartDate === next.sprintStartDate &&
  stableStringify(stored.config) === stableStringify(next.config) &&
  stableStringify(stored.resources) === stableStringify(next.resources) &&
  stableStringify(stored.tasks) === stableStringify(next.tasks);
