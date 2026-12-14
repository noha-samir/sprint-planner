/**
 * GET /api/history: lists a squad's archived sprints, or returns one archive by id. Anyone who can read the squad.
 * POST /api/history: archives the current sprint. Squad EM or super admin only.
 */
import { LARGE_JSON_BODY_LIMIT, readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { canManageSprintFromSession, canReadFromSession, forbidden, getSessionAccess, resolveRequestedSquadId, getSquadIdFromRequest, unauthenticated } from "@/lib/access/server";
import type { Config, Resource, Task } from "@/lib/scheduler/types";
import { prisma } from "@/lib/db/prisma";
import { toHistoryEntry, toHistoryListItem, writeSprintArchive } from "@/lib/history/archive";
import { withRoute, validationError, toErrorResponse } from "@/lib/http/apiError";

const normalizePayload = (
  payload: Partial<{
    tasks: Task[];
    resources: Resource[];
    config: Config;
  }>,
) => ({
  tasks: Array.isArray(payload.tasks) ? payload.tasks : [],
  resources: Array.isArray(payload.resources) ? payload.resources : [],
  config: payload.config,
});

async function handleGET(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access) return unauthenticated();
  const url = new URL(request.url);
  const requestedSquadId = await resolveRequestedSquadId(
    access,
    url.searchParams.get("squadId") ?? getSquadIdFromRequest(request),
  );
  if (!requestedSquadId || !canReadFromSession(access, requestedSquadId)) {
    return forbidden();
  }

  const entryId = url.searchParams.get("id")?.trim() ?? "";
  if (entryId) {
    const row = await prisma.sprintHistory.findFirst({
      where: { id: entryId, squadId: requestedSquadId },
    });
    if (!row) {
      return NextResponse.json({ error: "History entry not found." }, { status: 404 });
    }
    return NextResponse.json({ item: toHistoryEntry(row) });
  }

  const rows = await prisma.sprintHistory.findMany({
    where: { squadId: requestedSquadId },
    orderBy: { archivedAt: "desc" },
    select: {
      id: true,
      squadId: true,
      archivedAt: true,
      sprintStartDate: true,
      planningSunday: true,
      totalTasks: true,
      carryOverTasks: true,
      totalResources: true,
    },
  });
  return NextResponse.json({ items: rows.map(toHistoryListItem) });
}

async function handlePOST(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access) return unauthenticated();
  const requestedSquadId = await resolveRequestedSquadId(
    access,
    getSquadIdFromRequest(request),
  );
  if (!requestedSquadId) {
    return NextResponse.json({ error: "Squad is required." }, { status: 400 });
  }
  // Archiving a sprint is part of starting a new one: EM of the squad or super admin.
  if (!canManageSprintFromSession(access, requestedSquadId)) return forbidden();

  let parsedBody;
  try {
    const { parseHistoryWriteBody } = await import("@/lib/validation/apiBodies");
    parsedBody = parseHistoryWriteBody(await readJsonBody(request, LARGE_JSON_BODY_LIMIT));
  } catch (error) {
    const { ZodError } = await import("zod");
    if (error instanceof ZodError) {
      return validationError(error, "Invalid history payload.");
    }
    return unreadableBodyResponse(error);
  }

  const { tasks, resources, config } = normalizePayload({
    tasks: parsedBody.tasks as unknown as Task[] | undefined,
    resources: parsedBody.resources as unknown as Resource[] | undefined,
    config: parsedBody.config as unknown as Config,
  });
  if (!config) {
    return NextResponse.json({ error: "Invalid payload: config is required." }, { status: 400 });
  }

  const squadId = requestedSquadId;
  try {
    const { item, alreadyArchived } = await writeSprintArchive(prisma, squadId, { tasks, resources, config });
    return NextResponse.json(alreadyArchived ? { ok: true, item, alreadyArchived } : { ok: true, item });
  } catch (error) {
    return toErrorResponse(error, "Could not archive the sprint.", "api.history.post", { squadId });
  }
}

export const GET = withRoute("api.history.get", "Something went wrong. Please try again.", handleGET);
export const POST = withRoute("api.history.post", "Something went wrong. Please try again.", handlePOST);
