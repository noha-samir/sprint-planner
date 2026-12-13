import { NextResponse } from "next/server";
import { requireReadAccess } from "@/lib/integrations/jira/apiAuth";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { parseJiraIssueKey } from "@/lib/integrations/jira/issueKey";
import { fetchJiraIssuePreview } from "@/lib/integrations/jira/issuePreview";
import { withRoute, toErrorResponse } from "@/lib/http/apiError";

async function handleGET(request: Request) {
  const authResult = await requireReadAccess(request);
  if ("error" in authResult) {
    return authResult.error;
  }

  const url = new URL(request.url);
  const issueKeyParam = url.searchParams.get("issueKey") ?? "";
  const storyLinkParam = url.searchParams.get("storyLink") ?? "";
  const issueKey = parseJiraIssueKey(issueKeyParam) ?? parseJiraIssueKey(storyLinkParam);
  if (!issueKey) {
    return NextResponse.json({ error: "A valid Jira issue key or story link is required." }, { status: 400 });
  }

  try {
    const credentials = await requireJiraApiCredentials(authResult.squadId, authResult.access.email);
    const preview = await fetchJiraIssuePreview(credentials, issueKey);
    return NextResponse.json(preview);
  } catch (error) {
    return toErrorResponse(error, "Failed to load Jira issue preview.", "api.integrations.jira.issues.preview.get");
  }
}

export const GET = withRoute("api.integrations.jira.issues.preview.get", "Something went wrong. Please try again.", handleGET);
