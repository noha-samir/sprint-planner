import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { z } from "zod";
import { auth } from "@/auth";
import {
  canReadFromSession,
  forbidden,
  getSessionAccess,
  resolveRequestedSquadId,
} from "@/lib/access/server";
import { resolvePmStoryFlagsByIssueKeys } from "@/lib/integrations/jira/squadPmNames";
import { withRoute, validationError, toErrorResponse } from "@/lib/http/apiError";

const refreshBodySchema = z.object({
  issueKeys: z.array(z.string().trim().max(80)).max(500),
});

const getSquadIdFromRequest = (request: Request): string | null => {
  const url = new URL(request.url);
  return (
    request.headers.get("x-squad-id") ??
    request.headers.get("X-Squad-Id") ??
    url.searchParams.get("squadId")
  );
};

/** Mark which dashboard Jira keys are currently assigned to a squad PM. */
async function handlePOST(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access) return forbidden();

  let squadId: string | null;
  try {
    squadId = await resolveRequestedSquadId(access, getSquadIdFromRequest(request));
  } catch (error) {
    return toErrorResponse(error, "Failed to resolve squad", "api.squad-pms.refresh.post");
  }

  if (!squadId || !canReadFromSession(access, squadId)) {
    return forbidden();
  }

  let body: z.infer<typeof refreshBodySchema>;
  try {
    body = refreshBodySchema.parse(await readJsonBody(request));
  } catch (error) {
    if (error instanceof ZodError) {
      return validationError(error, "Invalid refresh payload.");
    }
    return unreadableBodyResponse(error);
  }

  try {
    const flags = await resolvePmStoryFlagsByIssueKeys(squadId, body.issueKeys);
    return NextResponse.json({ flags });
  } catch (error) {
    return toErrorResponse(error, "Failed to refresh PM story flags", "api.squad-pms.refresh.post");
  }
}

export const POST = withRoute("api.squad-pms.refresh.post", "Something went wrong. Please try again.", handlePOST);
