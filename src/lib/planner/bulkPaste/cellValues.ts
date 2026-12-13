/** Cell value parsing shared by the bulk grid: assignee name lists checked against the roster, and hour estimates. */
import type { Resource, ResourceType } from "@/lib/scheduler/types";

const splitAssigneeCell = (raw: string): string[] => {
  const trimmed = raw.trim();
  if (!trimmed) {
    return [];
  }
  return trimmed
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);
};

/**
 * Parse an hours cell: empty, invalid or negative becomes 0; otherwise capped at 80 and rounded to 2 decimals.
 * Accepts a comma as the decimal separator.
 * @param raw - Cell text.
 */
export const parseEstimationHours = (raw: string): number => {
  const trimmed = raw.trim();
  if (!trimmed) {
    return 0;
  }
  const value = Number(trimmed.replace(",", "."));
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.min(80, Math.round(value * 100) / 100);
};

/**
 * Group roster names by resource type for O(1) name checks while parsing assignee cells.
 * @param resources - Squad roster.
 * @returns Map of resource type to the set of roster names with that type.
 */
export const buildResourceSets = (resources: Resource[]) => {
  const byType = new Map<ResourceType, Set<string>>();
  resources.forEach((resource) => {
    const names = byType.get(resource.type) ?? new Set<string>();
    names.add(resource.name);
    byType.set(resource.type, names);
  });
  return byType;
};

/**
 * Split an assignee cell ("Quinn, Jordan") and keep only names on the roster for that role.
 * @param raw - Cell text; names separated by commas, semicolons or new lines.
 * @param label - Role label used in warnings, e.g. "BE".
 * @param knownNames - Roster names for that role (see `buildResourceSets`).
 * @returns Unique known names in typed order, plus one warning per unknown name.
 */
export const resolveAssignees = (
  raw: string,
  label: string,
  knownNames: Set<string>,
): { names: string[]; warnings: string[] } => {
  const tokens = splitAssigneeCell(raw);
  const names: string[] = [];
  const warnings: string[] = [];

  tokens.forEach((token) => {
    if (knownNames.has(token)) {
      if (!names.includes(token)) {
        names.push(token);
      }
      return;
    }
    warnings.push(`Unknown ${label} assignee: "${token}"`);
  });

  return { names, warnings };
};
