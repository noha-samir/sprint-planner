/**
 * GET/POST /api/capacity/jira-hours: the open squad's open-sprint Jira hours per person (Capacity page), plus
 * the hours its home people have on the squads that borrow them.
 * GET returns the saved reads. POST reads Jira again with the caller's own Jira sign-in (read only) and saves;
 * a squad read in the last minute is not read again, so repeated clicks do not call Jira.
 */
import { NextResponse } from "next/server";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { requireReadAccess } from "@/lib/tracker";
import { loadCapacityJiraHours, refreshCapacityJiraHours } from "@/lib/capacity/jiraHoursService";
import { toErrorResponse, withRoute } from "@/lib/http/apiError";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The saved reads for the open squad (`hours: null` when Jira was never read). */
async function handleGET(request: Request) {
  const authResult = await requireReadAccess(request);
  if ("error" in authResult) return authResult.error;
  try {
    return NextResponse.json(await loadCapacityJiraHours(authResult.squadId));
  } catch (error) {
    return toErrorResponse(error, "Could not load the Jira hours.", "api.capacity.jira-hours.get");
  }
}

/** Read the open squad's (and its lent people's squads') Jira hours again and save them. */
async function handlePOST(request: Request) {
  const authResult = await requireReadAccess(request);
  if ("error" in authResult) return authResult.error;
  const { squadId, access } = authResult;
  try {
    const credentials = await requireJiraApiCredentials(squadId, access.email);
    return NextResponse.json(await refreshCapacityJiraHours(squadId, credentials));
  } catch (error) {
    return toErrorResponse(error, "Could not read the open sprint from Jira.", "api.capacity.jira-hours.post");
  }
}

export const GET = withRoute("api.capacity.jira-hours.get", "Something went wrong. Please try again.", handleGET);
export const POST = withRoute("api.capacity.jira-hours.post", "Something went wrong. Please try again.", handlePOST);
