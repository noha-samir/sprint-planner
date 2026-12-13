/** GET and PUT /api/integrations/jira/config: read and save a squad's Jira settings. Super admin only. */
import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { normalizeJiraSiteUrl } from "@/lib/integrations/jira/credentials";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { requireSuperAdminAccess } from "@/lib/integrations/jira/apiAuth";
import { readSquadJiraConfig, writeSquadJiraConfig } from "@/lib/integrations/jira/configStore";
import { defaultParentStoryFieldIds, type SquadJiraConfig } from "@/lib/integrations/jira/types";
import { parseSquadJiraConfigWriteBody } from "@/lib/validation/apiBodies";
import { withRoute, validationError } from "@/lib/http/apiError";

async function handleGET(request: Request) {
  const authResult = await requireSuperAdminAccess(request);
  if ("error" in authResult) {
    return authResult.error;
  }

  const config = await readSquadJiraConfig(authResult.squadId);
  return NextResponse.json(config);
}

async function handlePUT(request: Request) {
  const authResult = await requireSuperAdminAccess(request);
  if ("error" in authResult) {
    return authResult.error;
  }

  let body;
  try {
    body = parseSquadJiraConfigWriteBody(await readJsonBody(request));
  } catch (error) {
    if (error instanceof ZodError) {
      return validationError(error, "Invalid Jira config payload.");
    }
    return unreadableBodyResponse(error);
  }

  if (typeof body.siteUrl === "string" && body.siteUrl.trim() && !normalizeJiraSiteUrl(body.siteUrl)) {
    return NextResponse.json(
      { error: "Jira site must be a Jira Cloud address like https://your-site.atlassian.net." },
      { status: 400 },
    );
  }

  const current = await readSquadJiraConfig(authResult.squadId);
  // Assignees are synced from Jira only — ignore client-supplied assigneeMap edits.
  const next: SquadJiraConfig = {
    ...current,
    ...body,
    siteUrl: typeof body.siteUrl === "string" ? body.siteUrl : current.siteUrl,
    parentStoryFields: {
      ...defaultParentStoryFieldIds(),
      ...current.parentStoryFields,
      ...body.parentStoryFields,
    },
    assigneeMap: current.assigneeMap,
    assigneesSyncedAt: current.assigneesSyncedAt,
  };
  await writeSquadJiraConfig(authResult.squadId, next);
  return NextResponse.json(await readSquadJiraConfig(authResult.squadId));
}

export const GET = withRoute("api.integrations.jira.config.get", "Something went wrong. Please try again.", handleGET);
export const PUT = withRoute("api.integrations.jira.config.put", "Something went wrong. Please try again.", handlePUT);
