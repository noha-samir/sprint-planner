/** GET/PUT /api/settings/jira-hours (J-1): Jira hours fields status changes need, shared by every squad. Read: signed in. Save: super admin. */
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getSessionAccess, isSuperAdminAccess, unauthenticated } from "@/lib/access/server";
import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { toErrorResponse, withRoute } from "@/lib/http/apiError";
import { readJiraHoursRules, writeJiraHoursRules } from "@/lib/settings/jiraHoursRulesStore";

export const dynamic = "force-dynamic";

/** The shared rules. Every signed-in role may read them. */
async function handleGET() {
  const access = getSessionAccess(await auth());
  if (!access) return unauthenticated();
  try {
    return NextResponse.json(await readJiraHoursRules());
  } catch (error) {
    return toErrorResponse(error, "Could not load the Jira hours settings.", "api.jira-hours.get");
  }
}

/** Save the shared rules. Super admin only. */
async function handlePUT(request: Request) {
  const access = getSessionAccess(await auth());
  if (!access) return unauthenticated();
  if (!isSuperAdminAccess(access)) {
    return NextResponse.json({ error: "Only a super admin can change the Jira hours settings." }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await readJsonBody(request, 32 * 1024);
  } catch (error) {
    return unreadableBodyResponse(error);
  }
  try {
    return NextResponse.json(await writeJiraHoursRules(body));
  } catch (error) {
    return toErrorResponse(error, "Could not save the Jira hours settings.", "api.jira-hours.put");
  }
}

export const GET = withRoute("api.jira-hours.get", "Something went wrong. Please try again.", handleGET);
export const PUT = withRoute("api.jira-hours.put", "Something went wrong. Please try again.", handlePUT);
