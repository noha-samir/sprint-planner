import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { z } from "zod";
import { auth } from "@/auth";
import { canReadFromSession, forbidden, getSessionAccess, resolveRequestedSquadId, getSquadIdFromRequest, unauthenticated } from "@/lib/access/server";
import { resolvePmStoryFlagsByIssueKeys } from "@/lib/tracker";
import { withRoute, validationError, toErrorResponse } from "@/lib/http/apiError";

const refreshBodySchema = z.object({
  issueKeys: z.array(z.string().trim().max(80)).max(500),
});

/** Mark which dashboard Jira keys are currently assigned to a squad PM. */
async function handlePOST(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access) return unauthenticated();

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
