/**
 * GET/POST /api/capacity/jira-hours: the open squad's open-sprint Jira hours per person (Capacity page).
 * GET returns the saved read. POST reads Jira again with the caller's own Jira sign-in (read only) and saves it;
 * a read from the last minute is returned as it is, so repeated clicks do not call Jira again.
 */
import { NextResponse } from "next/server";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { getTracker, readSquadJiraConfig, requireReadAccess } from "@/lib/tracker";
import { readSquadJiraHours, saveSquadJiraHours } from "@/lib/capacity/jiraHoursStore";
import { toErrorResponse, withRoute } from "@/lib/http/apiError";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** A newer read than this is reused instead of calling Jira again. */
const JIRA_HOURS_REUSE_MS = 60_000;

/** The saved read for the open squad (`hours: null` when Jira was never read). */
async function handleGET(request: Request) {
  const authResult = await requireReadAccess(request);
  if ("error" in authResult) return authResult.error;
  try {
    const [hours] = await readSquadJiraHours([authResult.squadId]);
    return NextResponse.json({ hours: hours ?? null });
  } catch (error) {
    return toErrorResponse(error, "Could not load the Jira hours.", "api.capacity.jira-hours.get");
  }
}

/** Read the open squad's Jira hours again and save them. */
async function handlePOST(request: Request) {
  const authResult = await requireReadAccess(request);
  if ("error" in authResult) return authResult.error;
  const { squadId, access } = authResult;
  try {
    const [saved] = await readSquadJiraHours([squadId]);
    if (saved && Date.now() - Date.parse(saved.fetchedAt) < JIRA_HOURS_REUSE_MS) {
      return NextResponse.json({ hours: saved, reused: true });
    }
    const credentials = await requireJiraApiCredentials(squadId, access.email);
    const config = await readSquadJiraConfig(squadId);
    const read = await getTracker().capacity.openSprintHours(credentials, config);
    const hours = await saveSquadJiraHours({ squadId, ...read });
    return NextResponse.json({ hours, reused: false });
  } catch (error) {
    return toErrorResponse(error, "Could not read the open sprint from Jira.", "api.capacity.jira-hours.post");
  }
}

export const GET = withRoute("api.capacity.jira-hours.get", "Something went wrong. Please try again.", handleGET);
export const POST = withRoute("api.capacity.jira-hours.post", "Something went wrong. Please try again.", handlePOST);
