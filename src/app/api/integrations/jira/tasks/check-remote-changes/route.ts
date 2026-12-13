import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { requireWriteAccess } from "@/lib/integrations/jira/apiAuth";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { JiraApiError } from "@/lib/integrations/jira/client";
import { findRemoteJiraChanges } from "@/lib/integrations/jira/remoteChanges";
import { parseJiraRemoteChangesBody } from "@/lib/validation/apiBodies";
import { withRoute } from "@/lib/http/apiError";

/**
 * Before push: report stories whose Jira parent or subtasks changed after our last pull/push.
 * Body: { tasks: [{ taskId, storyLink, lastPulledAt, lastPushedAt }] }
 * Returns: { changed: [{ taskId, keys, latestUpdatedAt, neverPulled }] } — read-only Jira search.
 */
async function handlePOST(request: Request) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) {
    return authResult.error;
  }

  let body;
  try {
    body = parseJiraRemoteChangesBody(await readJsonBody(request));
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Invalid remote-change check payload.", details: error.flatten() },
        { status: 400 },
      );
    }
    return unreadableBodyResponse(error);
  }

  try {
    const credentials = await requireJiraApiCredentials(authResult.squadId, authResult.access.email);
    const changed = await findRemoteJiraChanges(credentials, body.tasks);
    if (!changed) {
      return NextResponse.json({ error: "Could not check Jira for newer changes" }, { status: 502 });
    }
    return NextResponse.json({ changed });
  } catch (error) {
    if (error instanceof JiraApiError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Could not check Jira for newer changes" }, { status: 500 });
  }
}

export const POST = withRoute("api.integrations.jira.tasks.check-remote-changes.post", "Something went wrong. Please try again.", handlePOST);
