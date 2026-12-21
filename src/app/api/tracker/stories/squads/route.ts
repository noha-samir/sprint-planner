/**
 * POST /api/tracker/stories/squads: which of the given stories Jira gives to another squad (its Squad field).
 * Body: { issueKeys: string[] } (keys or links). Returns: { configured, otherSquadByKey } — read-only Jira search.
 * Needs write access to the squad.
 */
import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { getTracker, readSquadJiraConfig, requireWriteAccess } from "@/lib/tracker";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { withRoute, validationError, toErrorResponse } from "@/lib/http/apiError";

const storySquadsSchema = z.object({
  issueKeys: z.array(z.string().trim().min(1).max(2000)).min(1).max(500),
});

async function handlePOST(request: Request) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) {
    return authResult.error;
  }

  let body;
  try {
    body = storySquadsSchema.parse(await readJsonBody(request));
  } catch (error) {
    if (error instanceof ZodError) {
      return validationError(error, "Invalid squad check payload.");
    }
    return unreadableBodyResponse(error);
  }

  try {
    const squadConfig = await readSquadJiraConfig(authResult.squadId);
    const credentials = await requireJiraApiCredentials(authResult.squadId, authResult.access.email);
    const result = await getTracker().stories.findOtherSquads(credentials, squadConfig, body.issueKeys);
    if (!result) {
      return NextResponse.json({ error: "Could not read the Squad field from Jira" }, { status: 502 });
    }
    return NextResponse.json(result);
  } catch (error) {
    return toErrorResponse(error, "Could not read the Squad field from Jira", "api.tracker.stories.squads.post");
  }
}

export const POST = withRoute("api.tracker.stories.squads.post", "Something went wrong. Please try again.", handlePOST);
