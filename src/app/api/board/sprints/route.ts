/**
 * POST /api/board/sprints: start a new sprint. Archives the closing sprint and saves the new board
 * in one transaction, so either both happen or neither does. The squad's EM or a super admin.
 */
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { auth } from "@/auth";
import {
  canManageSprintFromSession,
  forbidden,
  getSessionAccess,
  getSquadIdFromRequest,
  isSuperAdminAccess,
  resolveRequestedSquadId,  unauthenticated,
} from "@/lib/access/server";
import { StalePlannerWriteError, writeSquadPlannerState } from "@/lib/authz/squadStorage";
import { writeSprintArchive } from "@/lib/history/archive";
import type { SprintHistoryEntry } from "@/lib/history/types";
import { withRoute, validationError, toErrorResponse } from "@/lib/http/apiError";
import { LARGE_JSON_BODY_LIMIT, readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { logger } from "@/lib/logging/logger";
import type { Config, Resource, Task } from "@/lib/scheduler/types";
import { historyWriteSchema, parsePlannerStateWriteBody } from "@/lib/validation/apiBodies";

const startSprintSchema = z.object({
  /** The closing sprint, as History keeps it. */
  archive: historyWriteSchema,
  /** The new sprint's board, as PUT /api/board takes it (with baseUpdatedAt). */
  board: z.unknown(),
});

async function handlePOST(request: Request) {
  const access = getSessionAccess(await auth());
  if (!access) return unauthenticated();
  let squadId: string | null;
  try {
    squadId = await resolveRequestedSquadId(access, getSquadIdFromRequest(request));
  } catch (error) {
    return toErrorResponse(error, "Failed to resolve squad", "api.board.sprints.post");
  }
  if (!squadId) return NextResponse.json({ error: "Squad is required." }, { status: 400 });
  if (!canManageSprintFromSession(access, squadId)) return forbidden();

  let archive: { tasks: Task[]; resources: Resource[]; config: Config };
  let board: ReturnType<typeof parsePlannerStateWriteBody>;
  try {
    const body = startSprintSchema.parse(await readJsonBody(request, LARGE_JSON_BODY_LIMIT));
    board = parsePlannerStateWriteBody(body.board);
    archive = {
      tasks: (body.archive.tasks ?? []) as unknown as Task[],
      resources: (body.archive.resources ?? []) as unknown as Resource[],
      config: body.archive.config as unknown as Config,
    };
  } catch (error) {
    if (error instanceof ZodError) return validationError(error, "Invalid new sprint payload.");
    return unreadableBodyResponse(error);
  }

  const baseUpdatedAt = typeof board.baseUpdatedAt === "string" ? board.baseUpdatedAt : null;
  const payload: Record<string, unknown> = { ...board, updatedAt: new Date().toISOString() };
  delete payload.baseUpdatedAt;

  try {
    let archived: { item: SprintHistoryEntry; alreadyArchived: boolean } | null = null;
    const saved = await writeSquadPlannerState(squadId, payload, {
      baseUpdatedAt,
      guardSprintLifecycle: isSuperAdminAccess(access) ? undefined : "em",
      newSprint: true,
      inTransaction: async (tx) => {
        archived = await writeSprintArchive(tx, squadId, archive);
      },
    });
    const result = archived as { item: SprintHistoryEntry; alreadyArchived: boolean } | null;
    logger.info("sprint_started", { squadId, archiveId: result?.item.id ?? null });
    return NextResponse.json({
      ok: true,
      updatedAt: saved.updatedAt,
      keptResources: saved.keptResources,
      archive: result?.item ?? null,
    });
  } catch (error) {
    if (error instanceof StalePlannerWriteError) {
      return NextResponse.json(
        { error: error.message, code: "STALE_WRITE", serverUpdatedAt: error.serverUpdatedAt },
        { status: 409 },
      );
    }
    return toErrorResponse(error, "Could not start the new sprint.", "api.board.sprints.post", { squadId });
  }
}

export const POST = withRoute("api.board.sprints.post", "Something went wrong. Please try again.", handlePOST);
