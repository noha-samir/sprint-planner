import { LARGE_JSON_BODY_LIMIT, readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { publicErrorMessage, publicErrorResponse } from "@/lib/http/publicErrorResponse";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { auth } from "@/auth";
import {
  canManageSprintFromSession,
  canReadFromSession,
  canWriteFromSession,
  forbidden,
  getSessionAccess,
  resolveRequestedSquadId,
} from "@/lib/access/server";
import {
  readSquadPlannerState,
  StalePlannerWriteError,
  writeSquadPlannerState,
} from "@/lib/authz/squadStorage";
import { logger } from "@/lib/logging/logger";
import { parsePlannerStateWriteBody } from "@/lib/validation/apiBodies";
import { withRoute } from "@/lib/http/apiError";

const getSquadIdFromRequest = (request: Request): string | null => {
  const url = new URL(request.url);
  return (
    request.headers.get("x-squad-id") ??
    request.headers.get("X-Squad-Id") ??
    url.searchParams.get("squadId")
  );
};

const isSuperAdmin = (access: { role: string; globalAdmin: boolean }) =>
  access.role === "super_admin" || access.globalAdmin;

async function handleGET(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access) return forbidden();
  try {
    const requestedSquadId = await resolveRequestedSquadId(access, getSquadIdFromRequest(request));
    if (!requestedSquadId || !canReadFromSession(access, requestedSquadId)) {
      return forbidden();
    }
    const data = await readSquadPlannerState(requestedSquadId);
    return NextResponse.json(data);
  } catch (error) {
    logger.error("planner_state_get_failed", {
      reason: error instanceof Error ? error.message : "unknown",
    });
    const message = publicErrorMessage(error, "Failed to load planner state");
    return NextResponse.json({ error: message }, { status: 503 });
  }
}

async function handlePOST(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access) return forbidden();

  let requestedSquadId: string | null;
  try {
    requestedSquadId = await resolveRequestedSquadId(access, getSquadIdFromRequest(request));
  } catch (error) {
    const message = publicErrorMessage(error, "Failed to resolve squad");
    return NextResponse.json({ error: message }, { status: 503 });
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
      return NextResponse.json(
        { error: "Invalid planner state payload.", details: error.flatten() },
        { status: 400 },
      );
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
      guardSprintLifecycle: isSuperAdmin(access)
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
    return publicErrorResponse(error, "Failed to save planner state", {
      event: "planner_state_save_failed",
      context: { squadId: requestedSquadId },
    });
  }
}

export const GET = withRoute("api.planner-state.get", "Something went wrong. Please try again.", handleGET);
export const POST = withRoute("api.planner-state.post", "Something went wrong. Please try again.", handlePOST);
