import { NextResponse } from "next/server";
import { auth } from "@/auth";
import {
  canReadFromSession,
  forbidden,
  getSessionAccess,
  resolveRequestedSquadId,
} from "@/lib/access/server";
import { resolveSquadPmRosterNames } from "@/lib/integrations/jira/squadPmNames";
import { withRoute, toErrorResponse } from "@/lib/http/apiError";

const getSquadIdFromRequest = (request: Request): string | null => {
  const url = new URL(request.url);
  return (
    request.headers.get("x-squad-id") ??
    request.headers.get("X-Squad-Id") ??
    url.searchParams.get("squadId")
  );
};

/** Return squad PM emails and resolved roster names for the Owner PM filter. */
async function handleGET(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access) return forbidden();

  let squadId: string | null;
  try {
    squadId = await resolveRequestedSquadId(access, getSquadIdFromRequest(request));
  } catch (error) {
    return toErrorResponse(error, "Failed to resolve squad", "api.squad-pms.get");
  }

  if (!squadId || !canReadFromSession(access, squadId)) {
    return forbidden();
  }

  try {
    const result = await resolveSquadPmRosterNames(squadId);
    return NextResponse.json(result);
  } catch (error) {
    return toErrorResponse(error, "Failed to resolve squad PMs", "api.squad-pms.get");
  }
}

export const GET = withRoute("api.squad-pms.get", "Something went wrong. Please try again.", handleGET);
