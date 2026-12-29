/** Browser-side request helpers for the task table's Jira actions. */
import type { PushProblem, RemoteChangedTask } from "@/lib/tracker/shared";
import type { Task } from "@/lib/scheduler/types";
import type { TransitionHoursStory } from "@/lib/settings/jiraHoursRules";
import { usePlannerStore } from "@/store/usePlannerStore";
import { JIRA_RETRY_DELAY_MS, type DiscoveredBoardStory } from "./helpers";

/**
 * Send a request and retry it once after a short delay on a network error or 5xx
 * (e.g. the database was waking up). Only use for idempotent calls such as Jira pull.
 * @param send - Builds and sends a fresh request each time.
 * @returns The first non-5xx response, or the retry's response.
 */
export const fetchWithOneRetry = async (send: () => Promise<Response>): Promise<Response> => {
  try {
    const response = await send();
    if (response.status < 500) return response;
  } catch {
    // Network error: fall through to the single retry.
  }
  await new Promise((resolve) => setTimeout(resolve, JIRA_RETRY_DELAY_MS));
  return send();
};

/**
 * Parse a JSON response body without throwing when the server returned a non-JSON error page.
 * @returns The parsed body, or an empty object when the body is not JSON.
 */
export const readJsonBody = async <T extends object>(response: Response): Promise<Partial<T>> => {
  try {
    return (await response.json()) as Partial<T>;
  } catch {
    return {};
  }
};

/**
 * Story-level error shown when a Jira pull/push request failed without a server message.
 * @param action - "Pull" or "Push".
 * @param status - HTTP status, or undefined when the server could not be reached.
 */
export const jiraRequestFailureMessage = (action: "Pull" | "Push", status?: number): string => {
  if (status === undefined) return `${action} failed — could not reach the server; check your connection and try again`;
  if (status >= 500) return `${action} failed — the server or database was busy (HTTP ${status}); try again`;
  return `${action} failed (HTTP ${status})`;
};

/**
 * Search Jira for squad tickets that are not on the board yet.
 * Same search as Actions → Pull: open sprint, leftover open work, and EM tickets with no sprint.
 * @param squadId - Active squad.
 * @returns Stories to add, a warning, and an error when the search failed.
 */
export const searchMissingJiraStories = async (
  squadId: string,
): Promise<{ stories: DiscoveredBoardStory[]; warning: string | null; error: string | null }> => {
  try {
    const response = await fetch("/api/tracker/stories/discovery", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-squad-id": squadId },
      body: JSON.stringify({
        existingStoryLinks: usePlannerStore
          .getState()
          .tasks.map((task) => task.storyLink)
          .filter((link) => link?.trim()),
        plannerResources: usePlannerStore.getState().resources.map((resource) => ({
          name: resource.name,
          type: resource.type,
        })),
      }),
    });
    const body = await readJsonBody<{
      error?: string;
      stories?: DiscoveredBoardStory[];
      warning?: string | null;
    }>(response);
    if (!response.ok) {
      return {
        stories: [],
        warning: null,
        error: body.error ?? "Failed to search Jira for tickets that are not on the board.",
      };
    }
    return { stories: body.stories ?? [], warning: body.warning || null, error: null };
  } catch {
    return { stories: [], warning: null, error: "Failed to search Jira for tickets that are not on the board." };
  }
};

/**
 * Ask Jira which of these stories its Squad field gives to another squad.
 * @param issueKeys - Story keys (or links).
 * @returns Issue key → other squad name (null when it is this squad), {} when the squad has no Squad field set up,
 * or null when the check failed.
 */
export const checkStorySquads = async (
  squadId: string,
  issueKeys: string[],
): Promise<Record<string, string | null> | null> => {
  if (issueKeys.length === 0) return {};
  try {
    const response = await fetch("/api/tracker/stories/squads", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-squad-id": squadId },
      body: JSON.stringify({ issueKeys }),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { configured?: boolean; otherSquadByKey?: Record<string, string | null> };
    return body.configured ? (body.otherSquadByKey ?? {}) : {};
  } catch {
    return null;
  }
};

const HOURS_CHECK_CHUNK = 100;

/** What the check before Push found. */
export type PushCheckResult = { stories: TransitionHoursStory[]; problems: PushProblem[] };

/**
 * The check before Push: the empty hours Jira needs for this push's status changes (J-1), and anything that would
 * stop the Push (any problem blocks the whole Push).
 * @param squadId - Active squad.
 * @param tasksToCheck - Stories about to be pushed.
 * @returns The asks and problems, or null when the check itself failed (nothing is pushed then).
 */
export const checkBeforePush = async (squadId: string, tasksToCheck: Task[]): Promise<PushCheckResult | null> => {
  const result: PushCheckResult = { stories: [], problems: [] };
  for (let start = 0; start < tasksToCheck.length; start += HOURS_CHECK_CHUNK) {
    try {
      const response = await fetch("/api/tracker/stories/hours-check", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-squad-id": squadId },
        body: JSON.stringify({ tasks: tasksToCheck.slice(start, start + HOURS_CHECK_CHUNK) }),
      });
      if (!response.ok) return null;
      const body = await readJsonBody<Partial<PushCheckResult>>(response);
      if (Array.isArray(body.stories)) result.stories.push(...body.stories);
      if (Array.isArray(body.problems)) result.problems.push(...body.problems);
    } catch {
      return null;
    }
  }
  return result;
};

/**
 * Ask Jira which stories changed after our last pull/push.
 * @returns Changed stories, or null when the check failed (push can still continue after confirm).
 */
export const checkRemoteJiraChanges = async (squadId: string, tasksToCheck: Task[]): Promise<RemoteChangedTask[] | null> => {
  try {
    const response = await fetch("/api/tracker/stories/changes", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-squad-id": squadId },
      body: JSON.stringify({
        tasks: tasksToCheck.map((task) => ({
          taskId: task.id,
          storyLink: task.storyLink,
          lastPulledAt: task.jira?.lastPulledAt ?? null,
          lastPushedAt: task.jira?.lastPushedAt ?? null,
        })),
      }),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { changed?: RemoteChangedTask[] };
    return body.changed ?? [];
  } catch {
    return null;
  }
};
