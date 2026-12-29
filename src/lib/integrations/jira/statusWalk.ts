import { behavesLikeStatus, isTodoTaskStatus } from "@/lib/scheduler/taskStatus";

/**
 * Forward workflow through release:
 * (Ready for Development / Backlog / …) → To Do → In Progress → Ready for Review →
 * Ready for Testing → Testing → Pending Bug Fixes → STAGING → UAT → Ready for Production → Production → Done.
 * A parent push stops at Production. Done is the step after that, used when a subtask is closed.
 * Blocked and Cancelled are not steps on this path.
 */
const FORWARD_STEP_RANK: Record<string, number> = {
  "to do": 0,
  todo: 0,
  "in progress": 1,
  "ready for review": 2,
  "initial review": 3,
  "final review": 4,
  "ready for testing": 5,
  testing: 6,
  "pending bug fixes": 7,
  staging: 8,
  uat: 9,
  "ready for production": 10,
  production: 11,
  done: 12,
};

const PRE_DEVELOPMENT_RANK = -1;

/**
 * Statuses that sit before engineering To Do. Jira will not move these straight to To Do.
 * Kept beside the delivery report's product-status list.
 */
const PRE_DEVELOPMENT_STATUSES = new Set([
  "backlog",
  "ready for development",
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

/**
 * Position of a status on the forward workflow.
 * Pre-development statuses (Ready for Development, Backlog, design / discovery) sit one step before To Do,
 * since Jira usually only allows them to move to To Do first.
 * @param status - Planner or Jira status name.
 * @returns Rank, or null when the status is not part of the stepped workflow (Blocked, Cancelled).
 */
export const jiraStatusForwardRank = (status: string): number | null => {
  const value = behavesLikeStatus(status).trim().toLowerCase();
  if (value in FORWARD_STEP_RANK) return FORWARD_STEP_RANK[value];
  if (PRE_DEVELOPMENT_STATUSES.has(value)) return PRE_DEVELOPMENT_RANK;
  return isTodoTaskStatus(status) && !value.includes("review") ? PRE_DEVELOPMENT_RANK : null;
};

/**
 * True when the status is still with product, before engineering To Do.
 * @param status - Planner or Jira status name.
 */
export const isPreDevelopmentJiraStatus = (status: string): boolean =>
  jiraStatusForwardRank(status) === PRE_DEVELOPMENT_RANK;

/**
 * Product-team status that must pass through Ready for Development before To Do.
 * Ready for Development and Backlog are already the step before To Do.
 * @param status - Planner or Jira status name.
 */
export const isProductHandoffStatus = (status: string): boolean => {
  const value = behavesLikeStatus(status).trim().toLowerCase();
  return PRE_DEVELOPMENT_STATUSES.has(value) && value !== "backlog" && value !== "ready for development";
};

/** Bug-fix loop statuses: a walk forward never steps into them (Jira only goes back from there); they can be a target. */
const LOOP_BACK_STATUSES = new Set(["pending bug fixes"]);

/**
 * True for a status a forward walk must not use as a step (e.g. Pending Bug Fixes, which only leads back).
 * @param status - Planner or Jira status name.
 */
export const isLoopBackJiraStatus = (status: string): boolean =>
  LOOP_BACK_STATUSES.has(behavesLikeStatus(status).trim().toLowerCase());

export type JiraStatusJump = {
  fromStatus: string;
  toStatus: string;
};

/**
 * A push that must walk Jira: the planner status is more than one step ahead of the status Jira last held,
 * or the story is leaving a product status for To Do or later. Jira will not take that shortcut.
 * @param fromStatus - Status from the last pull or push.
 * @param toStatus - Status the planner will send.
 * @returns The two names, or null when the move is one engineering step, backward, or off the release path.
 */
export const jiraStatusJump = (fromStatus: string, toStatus: string): JiraStatusJump | null => {
  const fromRank = jiraStatusForwardRank(fromStatus);
  const toRank = jiraStatusForwardRank(toStatus);
  if (fromRank == null || toRank == null || toRank < fromRank) return null;
  const leavesProduct = isProductHandoffStatus(fromStatus) && toRank >= 0;
  if (!leavesProduct && toRank - fromRank <= 1) return null;
  return { fromStatus: fromStatus.trim(), toStatus: toStatus.trim() };
};

const MAX_JUMP_STORIES = 12;

/**
 * Confirm text shown before a push that walks Jira through intermediate statuses.
 * @param jumps - Stories whose planner status is more than one step ahead of Jira.
 * @returns The warning, or null when nothing jumps.
 */
export const formatJiraStatusJumpWarning = (
  jumps: Array<{ storyName: string; fromStatus: string; toStatus: string }>,
): string | null => {
  if (jumps.length === 0) return null;
  const shown = jumps.slice(0, MAX_JUMP_STORIES);
  const lines = shown.map((jump) => `• ${jump.storyName} — ${jump.fromStatus} → ${jump.toStatus}`);
  if (jumps.length > shown.length) {
    lines.push(`• and ${jumps.length - shown.length} more`);
  }
  const leavesProduct = jumps.some((jump) => isProductHandoffStatus(jump.fromStatus));
  const lead = leavesProduct
    ? "Jira cannot move a product status straight to To Do. Push will move it to Ready for Development, then To Do. If that path stops early, the story stays on the last status Jira accepted."
    : "Jira will walk through each status in between, one step at a time, until it matches the planner.";
  return [lead, ...lines].join("\n");
};
