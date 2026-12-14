import { LARGE_JSON_BODY_LIMIT, readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { auth } from "@/auth";
import { canManageSprintFromSession, canReadFromSession, canWriteFromSession, forbidden, getSessionAccess, resolveRequestedSquadId, getSquadIdFromRequest, isSuperAdminAccess, unauthenticated } from "@/lib/access/server";
import {
  readSquadBoardVersion,
  readSquadPlannerState,
  StalePlannerWriteError,
  writeSquadPlannerState,
} from "@/lib/authz/squadStorage";
import { logger } from "@/lib/logging/logger";
import { PublicError } from "@/lib/http/publicError";
import { parsePlannerStateWriteBody } from "@/lib/validation/apiBodies";
import { withRoute, validationError, toErrorResponse } from "@/lib/http/apiError";

async function handleGET(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access) return unauthenticated();
  try {
    const requestedSquadId = await resolveRequestedSquadId(access, getSquadIdFromRequest(request));
    if (!requestedSquadId || !canReadFromSession(access, requestedSquadId)) {
      return forbidden();
    }
    // Cheap poll: answer 304 when the client already has this board version.
    const etagFor = (version: string | null) => `W/"${requestedSquadId}:${version ?? "empty"}"`;
    const ifNoneMatch = request.headers.get("if-none-match");
    if (ifNoneMatch) {
      const version = await readSquadBoardVersion(requestedSquadId);
      if (ifNoneMatch === etagFor(version)) {
        return new NextResponse(null, { status: 304, headers: { ETag: etagFor(version), "Cache-Control": "no-store" } });
      }
    }
    const data = await readSquadPlannerState(requestedSquadId);
    return NextResponse.json(data, { headers: { ETag: etagFor(typeof data.updatedAt === "string" ? data.updatedAt : null), "Cache-Control": "no-store" } });
  } catch (error) {
    // A refusal (e.g. a squad outside the session) is an answer, not a failure: do not log it as an error.
    if (!(error instanceof PublicError && error.status < 500)) {
      logger.error("planner_state_get_failed", {
        reason: error instanceof Error ? error.message : "unknown",
      });
    }
    return toErrorResponse(error, "Failed to load planner state", "api.planner-state.get");
  }
}

async function handlePOST(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access) return unauthenticated();

  let requestedSquadId: string | null;
  try {
    requestedSquadId = await resolveRequestedSquadId(access, getSquadIdFromRequest(request));
  } catch (error) {
    return toErrorResponse(error, "Failed to resolve squad", "api.planner-state.post");
  }

  if (!requestedSquadId) {
    return NextResponse.json({ error: "Squad is required" }, { status: 400 });
  }
  if (!canWriteFromSession(access, requestedSquadId)) {
    return forbidden();
  }

  let parsed;
  try {
    parsed = parsePlannerStateWriteBody(await readJsonBody(request, LARGE_JSON_BODY_LIMIT));
  } catch (error) {
    if (error instanceof ZodError) {
      return validationError(error, "Invalid planner state payload.");
    }
    return unreadableBodyResponse(error);
  }

  const baseUpdatedAt = typeof parsed.baseUpdatedAt === "string" ? parsed.baseUpdatedAt : null;
  const rest = { ...parsed };
  delete rest.baseUpdatedAt;
  const payload = {
    ...rest,
    updatedAt: new Date().toISOString(),
  };

  try {
    const saved = await writeSquadPlannerState(requestedSquadId, payload, {
      baseUpdatedAt,
      guardSprintLifecycle: isSuperAdminAccess(access)
        ? undefined
        : canManageSprintFromSession(access, requestedSquadId)
          ? "em"
          : "editor",
    });
    logger.info("planner_state_saved", {
      squadId: requestedSquadId,
      taskCount: Array.isArray(parsed.tasks) ? parsed.tasks.length : 0,
    });
    return NextResponse.json({
      ok: true,
      updatedAt: saved.updatedAt,
      keptResources: saved.keptResources,
    });
  } catch (error) {
    if (error instanceof StalePlannerWriteError) {
      return NextResponse.json(
        {
          error: error.message,
          code: "STALE_WRITE",
          serverUpdatedAt: error.serverUpdatedAt,
        },
        { status: 409 },
      );
    }
    return toErrorResponse(error, "Failed to save planner state", "api.planner-state.post", { squadId: requestedSquadId });
  }
}

export const GET = withRoute("api.planner-state.get", "Something went wrong. Please try again.", handleGET);
export const POST = withRoute("api.planner-state.post", "Something went wrong. Please try again.", handlePOST);
/** Save the board (the same as POST, which stays for older clients). */
export const PUT = POST;
