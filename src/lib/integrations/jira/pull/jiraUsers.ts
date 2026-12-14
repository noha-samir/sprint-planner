/** Jira user fields for Pull: reading them, mapping them onto roster names, and cleaning up assignee name lists. */
import {
  matchPlannerPerson,
  isBlockedEngineeringAssignee,
  type PlannerPersonRef,
} from "@/lib/planner/resourceIdentity";

/** A Jira user as Pull reads it: account id and display name. */
export type JiraUserField = {
  accountId?: string;
  displayName?: string;
};

const reverseAssigneeMap = (assigneeMap: Record<string, string>): Map<string, string> => {
  const reversed = new Map<string, string>();
  for (const [plannerName, accountId] of Object.entries(assigneeMap)) {
    const id = accountId.trim();
    const name = plannerName.trim();
    if (id && name && !reversed.has(id)) {
      reversed.set(id, name);
    }
  }
  return reversed;
};

/**
 * Map a Jira user onto a planner resource canonical name.
 * Order: assigneeMap → roster name/nickname fuzzy match. Never stores unmapped Jira display names.
 */
export const resolvePlannerNameFromJiraUser = (
  user: JiraUserField | null | undefined,
  assigneeMap: Record<string, string>,
  people: PlannerPersonRef[],
): { name: string; warning?: string } | null => {
  if (!user) {
    return null;
  }
  const accountId = user.accountId?.trim() ?? "";
  const displayName = user.displayName?.trim() ?? "";
  if (!accountId && !displayName) {
    return null;
  }

  const byAccount = accountId ? reverseAssigneeMap(assigneeMap).get(accountId) : undefined;
  if (byAccount) {
    const mappedPerson = matchPlannerPerson(byAccount, people);
    return { name: mappedPerson?.name ?? byAccount };
  }

  if (displayName) {
    const matched = matchPlannerPerson(displayName, people);
    if (matched) {
      return { name: matched.name };
    }
    return null;
  }

  return null;
};

/**
 * Read a Jira user field as account id and display name. A plain string becomes the display name.
 * Returns null when neither is present.
 */
export const extractJiraUserField = (value: unknown): JiraUserField | null => {
  if (!value || typeof value !== "object") {
    if (typeof value === "string" && value.trim()) {
      return { displayName: value.trim() };
    }
    return null;
  }
  const record = value as JiraUserField;
  if (!record.accountId?.trim() && !record.displayName?.trim()) {
    return null;
  }
  return {
    accountId: record.accountId?.trim(),
    displayName: record.displayName?.trim(),
  };
};

/** Trimmed names with blanks and repeats removed, first occurrence kept. */
export const uniqueAssigneeNames = (names: string[]): string[] => {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const name of names) {
    const trimmed = name.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    unique.push(trimmed);
  }
  return unique;
};

/** Normalizes a roster given as people or bare names into planner person refs. */
export const toPlannerPeople = (
  peopleOrNames: PlannerPersonRef[] | string[] = [],
): PlannerPersonRef[] =>
  peopleOrNames.map((item) =>
    typeof item === "string"
      ? { name: item }
      : { name: item.name, nickname: item.nickname, type: item.type },
  );

/** Drops names that may not be FE/BE/mobile assignees (for example PMs or QCs on the roster). */
export const engineeringAssigneeNames = (
  names: string[],
  people: PlannerPersonRef[],
): string[] => names.filter((name) => !isBlockedEngineeringAssignee(name, people));
