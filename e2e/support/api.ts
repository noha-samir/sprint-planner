/** Request helpers for the API tests: headers for a signed-in role, and JSON bodies. */
import type { APIRequestContext, APIResponse } from "@playwright/test";
import { readState, type E2ERole } from "./state";

export const state = readState();

/** Headers for a request as `role` (or signed out with null), sent from this site. */
export const headersFor = (role: E2ERole | null, squadId: string = state.squads.north): Record<string, string> => ({
  origin: state.baseUrl,
  "x-squad-id": squadId,
  ...(role ? { cookie: state.cookies[role] } : {}),
});

/** GET `url` as `role`. */
export const getAs = (request: APIRequestContext, role: E2ERole | null, url: string, squadId?: string): Promise<APIResponse> =>
  request.get(url, { headers: headersFor(role, squadId) });

/** Send JSON to `url` as `role`. */
export const sendAs = (
  request: APIRequestContext,
  method: "post" | "put" | "patch" | "delete",
  role: E2ERole | null,
  url: string,
  data: unknown,
  squadId?: string,
): Promise<APIResponse> => request[method](url, { headers: headersFor(role, squadId), data });

/** A small story in the open Jira sprint (the dashboard's default filter), without a Jira link. */
export const story = (id: string, storyName: string, status = "To Do") => ({
  id,
  storyName,
  storyLink: "",
  status,
  issueType: "Story",
  jiraSprintId: 1,
  jiraSprintName: "E2E sprint",
  jiraSprintState: "active",
  feHours: 4,
  beHours: 4,
  qcHours: 2,
});
