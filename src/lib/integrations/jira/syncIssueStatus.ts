/**
 * Walks a Jira issue's status toward the planner's status, one transition at a time (Push), and tells the check before
 * Push whether Jira offers a first step. A forward walk never steps into a bug-fix loop status (Pending Bug Fixes).
 */
import type { JiraApiCredentials } from "./credentials";
import {
  getJiraIssueStatusName,
  listJiraIssueTransitions,
  transitionJiraIssue,
  type JiraIssueTransition,
} from "./client";
import { isProductTeamStatus } from "./deliveryReport";
import { isSameJiraStatus, pickTransitionForTargetStatus } from "./statusMap";
import { isLoopBackJiraStatus, isPreDevelopmentJiraStatus, jiraStatusForwardRank } from "./statusWalk";

export type SyncIssueStatusResult = {
  changed: boolean;
  fromStatus: string;
  toStatus: string | null;
  warning?: string;
};

/** One transition per status on the release path, plus a detour when Jira's next step is an earlier release status. */
const MAX_FORWARD_STEPS = 16;

/** One status step; when Jira refuses it and hours are waiting (J-1), the step is sent once more with them. */
const transitionWithFieldsOnRefusal = async (
  credentials: JiraApiCredentials,
  issueKey: string,
  transitionId: string,
  fields: Record<string, unknown> | undefined,
): Promise<void> => {
  try {
    await transitionJiraIssue(credentials, issueKey, transitionId);
  } catch (error) {
    if (!fields || Object.keys(fields).length === 0) throw error;
    await transitionJiraIssue(credentials, issueKey, transitionId, fields);
  }
};

const statusKey = (status: string): string => status.trim().toLowerCase();

const READY_FOR_DEVELOPMENT = "ready for development";

/**
 * First step out of a product status toward To Do or later: Ready for Development when Jira offers it.
 * A direct jump to To Do is what Jira rejects, so this step comes before that transition.
 * @param transitions - Transitions Jira offers from the current status.
 * @param currentStatus - Status the issue is in now.
 * @param targetStatus - Status the planner is sending.
 * @param visited - Statuses already applied in this push.
 * @returns The Ready for Development transition, or null when this step does not apply.
 */
const pickProductDevelopmentExit = (
  transitions: JiraIssueTransition[],
  currentStatus: string,
  targetStatus: string,
  visited: Set<string>,
): JiraIssueTransition | null => {
  if (!isProductTeamStatus(currentStatus) || isPreDevelopmentJiraStatus(targetStatus)) return null;
  if (jiraStatusForwardRank(targetStatus) == null) return null;
  if (visited.has(READY_FOR_DEVELOPMENT)) return null;
  return (
    transitions.find(
      (transition) =>
        statusKey(transition.toStatusName) === READY_FOR_DEVELOPMENT &&
        !visited.has(statusKey(transition.toStatusName)),
    ) ?? null
  );
};

/**
 * Next forward transition toward the target when Jira has no direct one: the next status on the
 * release path (STAGING → UAT → Ready for Production → Production), not a later status offered at the same time.
 */
const pickForwardStepTransition = (
  transitions: JiraIssueTransition[],
  currentStatus: string,
  targetStatus: string,
  visited: Set<string>,
): JiraIssueTransition | null => {
  const currentRank = jiraStatusForwardRank(currentStatus);
  const targetRank = jiraStatusForwardRank(targetStatus);
  if (currentRank == null || targetRank == null || targetRank <= currentRank) return null;
  let best: { transition: JiraIssueTransition; rank: number } | null = null;
  for (const transition of transitions) {
    const rank = jiraStatusForwardRank(transition.toStatusName);
    if (rank == null || rank <= currentRank || rank >= targetRank) continue;
    if (visited.has(statusKey(transition.toStatusName)) || isLoopBackJiraStatus(transition.toStatusName)) continue;
    if (!best || rank < best.rank) best = { transition, rank };
  }
  return best?.transition ?? null;
};

/**
 * When the forward step is missing, take the closest earlier release status that has not been used yet.
 * To Do, Done, Blocked, and Cancelled are not detours.
 * @param visited - Statuses already applied in this push, so the walk cannot bounce.
 */
const pickReleaseDetourTransition = (
  transitions: JiraIssueTransition[],
  currentStatus: string,
  targetStatus: string,
  visited: Set<string>,
): JiraIssueTransition | null => {
  const currentRank = jiraStatusForwardRank(currentStatus);
  const targetRank = jiraStatusForwardRank(targetStatus);
  if (currentRank == null || targetRank == null || targetRank <= currentRank) return null;
  let best: { transition: JiraIssueTransition; rank: number } | null = null;
  for (const transition of transitions) {
    const rank = jiraStatusForwardRank(transition.toStatusName);
    if (rank == null || rank <= 0 || rank >= currentRank || rank >= targetRank) continue;
    if (visited.has(statusKey(transition.toStatusName)) || isLoopBackJiraStatus(transition.toStatusName)) continue;
    if (!best || rank > best.rank) best = { transition, rank };
  }
  return best?.transition ?? null;
};

/** The next step of a walk toward `target`, and whether it lands on the target itself. */
const nextStatusStep = (
  open: JiraIssueTransition[],
  currentStatus: string,
  target: string,
  visited: Set<string>,
): { next: JiraIssueTransition | null; direct: boolean } => {
  const developmentExit = pickProductDevelopmentExit(open, currentStatus, target, visited);
  const direct = developmentExit ? null : pickTransitionForTargetStatus(open, target);
  const next =
    developmentExit ??
    direct ??
    pickForwardStepTransition(open, currentStatus, target, visited) ??
    pickReleaseDetourTransition(open, currentStatus, target, visited);
  return { next, direct: Boolean(direct) };
};

/**
 * The first step a status walk from `currentStatus` toward `targetStatus` would take, without moving anything
 * (the check before Push). Jira only shows the steps from the current status, so later steps are not checked.
 * @param transitions - Transitions Jira offers from the current status.
 * @returns The transition, or null when Jira offers no way toward the target.
 */
export const firstStatusStep = (
  transitions: JiraIssueTransition[],
  currentStatus: string,
  targetStatus: string,
): JiraIssueTransition | null =>
  nextStatusStep(transitions, currentStatus, targetStatus.trim(), new Set([statusKey(currentStatus)])).next;

/**
 * Push planner status to Jira by transitioning the parent issue to that status name.
 * When the workflow has no direct transition, steps forward one status at a time
 * through Ready for Testing, then STAGING → UAT → Ready for Production → Production (never through Pending Bug Fixes).
 * A product status moving to To Do steps through Ready for Development, then To Do.
 * A transition Jira rejects is skipped. The story stays on the furthest status that was accepted.
 * @param transitionFields - Hours Jira did not take as an edit (J-1): a refused step is tried once more with them.
 * @returns `warning` when the target could not be reached (possibly after some forward steps).
 */
export const pushPlannerStatusToJira = async (
  credentials: JiraApiCredentials,
  issueKey: string,
  targetStatusName: string,
  transitionFields?: Record<string, unknown>,
): Promise<SyncIssueStatusResult> => {
  const target = targetStatusName.trim();
  if (!target) {
    return {
      changed: false,
      fromStatus: "",
      toStatus: null,
      warning: `No status set on planner task for ${issueKey}`,
    };
  }

  const fromStatus = await getJiraIssueStatusName(credentials, issueKey);
  if (isSameJiraStatus(fromStatus, target)) {
    return { changed: false, fromStatus, toStatus: fromStatus };
  }

  let currentStatus = fromStatus;
  let transitions = await listJiraIssueTransitions(credentials, issueKey);
  const visited = new Set([statusKey(fromStatus)]);
  const rejected = new Set<string>();
  let lastRefusal = "";
  for (let step = 0; step < MAX_FORWARD_STEPS; step += 1) {
    const open = transitions.filter((transition) => !rejected.has(statusKey(transition.toStatusName)));
    const { next, direct } = nextStatusStep(open, currentStatus, target, visited);
    if (!next) break;
    try {
      await transitionWithFieldsOnRefusal(credentials, issueKey, next.id, transitionFields);
    } catch (error) {
      rejected.add(statusKey(next.toStatusName));
      lastRefusal = error instanceof Error ? error.message : "Jira refused the transition";
      continue;
    }
    currentStatus = next.toStatusName;
    visited.add(statusKey(currentStatus));
    if (direct || isSameJiraStatus(currentStatus, target)) {
      return { changed: true, fromStatus, toStatus: currentStatus };
    }
    transitions = await listJiraIssueTransitions(credentials, issueKey);
  }

  const available = transitions.map((item) => item.toStatusName).join(", ") || "none";
  const refusal = lastRefusal ? ` ${lastRefusal}` : "";
  if (currentStatus === fromStatus) {
    return {
      changed: false,
      fromStatus,
      toStatus: null,
      warning: `Could not move ${issueKey} from "${fromStatus}" to "${target}". Available from here: ${available}${refusal}`,
    };
  }
  return {
    changed: true,
    fromStatus,
    toStatus: currentStatus,
    warning:
      `Moved ${issueKey} from "${fromStatus}" to "${currentStatus}" but could not continue to "${target}". ` +
      `Available from here: ${available}`,
  };
};
