/** Jira sprint reads for the delivery report: every sprint on the project's boards, and one issue's sprints. */
import type { JiraApiCredentials } from "../credentials";
import { jiraAgileFetch } from "../client";
import type { DeliveryBoardSprint, DeliverySprintRef } from "../deliveryReport";

const readAgilePage = async <T>(
  credentials: JiraApiCredentials,
  path: string,
): Promise<{ values: T[]; isLast: boolean } | null> => {
  const response = await jiraAgileFetch(credentials, path);
  if (!response.ok) {
    await response.text().catch(() => "");
    return null;
  }
  const body = (await response.json()) as { values?: T[]; isLast?: boolean };
  return { values: body.values ?? [], isLast: body.isLast !== false };
};

/**
 * Sprints on this project's boards, including closed ones, so overlap uses Jira dates.
 * A board that does not support sprints is skipped.
 * @param credentials - Signed-in Jira credentials.
 * @param projectKey - Project key.
 */
export const listProjectSprints = async (
  credentials: JiraApiCredentials,
  projectKey: string,
): Promise<Array<DeliveryBoardSprint & { boardId: number }>> => {
  const boards = await readAgilePage<{ id?: number }>(
    credentials,
    `/board?projectKeyOrId=${encodeURIComponent(projectKey)}&maxResults=50`,
  );
  const byId = new Map<number, DeliveryBoardSprint & { boardId: number }>();
  for (const board of boards?.values ?? []) {
    if (typeof board.id !== "number") continue;
    for (const state of ["active", "closed", "future"]) {
      let startAt = 0;
      for (let page = 0; page < 6; page += 1) {
        const loaded = await readAgilePage<{
          id?: number;
          name?: string;
          state?: string;
          startDate?: string;
          endDate?: string;
          completeDate?: string;
        }>(
          credentials,
          `/board/${board.id}/sprint?state=${state}&startAt=${startAt}&maxResults=50`,
        );
        if (!loaded) break;
        for (const sprint of loaded.values) {
          if (typeof sprint.id !== "number" || byId.has(sprint.id)) continue;
          const name = sprint.name?.trim();
          if (!name) continue;
          byId.set(sprint.id, {
            id: sprint.id,
            boardId: board.id,
            name,
            state: (sprint.state ?? state).toLowerCase(),
            startDate: sprint.startDate ?? null,
            endDate: sprint.endDate ?? sprint.completeDate ?? null,
          });
        }
        if (loaded.isLast || loaded.values.length < 50) break;
        startAt += loaded.values.length;
      }
    }
  }
  return [...byId.values()];
};

/** The current and closed sprints of one issue, deduplicated; empty when Jira refuses. */
export const readSprints = async (credentials: JiraApiCredentials, issueKey: string): Promise<DeliverySprintRef[]> => {
  const response = await jiraAgileFetch(credentials, `/issue/${encodeURIComponent(issueKey)}`);
  if (!response.ok) {
    await response.text().catch(() => "");
    return [];
  }
  const body = (await response.json()) as {
    fields?: {
      sprint?: { id?: number; name?: string; state?: string; startDate?: string; endDate?: string } | null;
      closedSprints?: Array<{ id?: number; name?: string; state?: string; startDate?: string; endDate?: string }>;
    };
  };
  const rows = [
    ...(body.fields?.sprint ? [body.fields.sprint] : []),
    ...(body.fields?.closedSprints ?? []),
  ];
  const seen = new Set<string>();
  const sprints: DeliverySprintRef[] = [];
  for (const sprint of rows) {
    const name = sprint.name?.trim();
    if (!name) continue;
    const id = typeof sprint.id === "number" ? sprint.id : null;
    const key = id != null ? `id:${id}` : `name:${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    sprints.push({
      id,
      name,
      state: sprint.state?.trim().toLowerCase() || "closed",
      startDate: sprint.startDate ?? null,
      endDate: sprint.endDate ?? null,
    });
  }
  return sprints;
};
