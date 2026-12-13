/**
 * GET /api/history: lists a squad's archived sprints, or returns one archive by id. Anyone who can read the squad.
 * POST /api/history: archives the current sprint. Squad EM or super admin only.
 */
import { LARGE_JSON_BODY_LIMIT, readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { auth } from "@/auth";
import { canManageSprintFromSession, canReadFromSession, forbidden, getSessionAccess, resolveRequestedSquadId, getSquadIdFromRequest } from "@/lib/access/server";
import type { Config, Resource, Task } from "@/lib/scheduler/types";
import type { SprintHistoryEntry, SprintHistoryListItem } from "@/lib/history/types";
import { prisma } from "@/lib/db/prisma";
import { isSameArchive } from "@/lib/history/sameSnapshot";
import { withRoute, validationError, toErrorResponse } from "@/lib/http/apiError";

const asJson = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;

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

const toListItem = (row: {
  id: string;
  squadId: string;
  archivedAt: Date;
  sprintStartDate: string;
  planningSunday: string;
  totalTasks: number;
  carryOverTasks: number;
  totalResources: number;
}): SprintHistoryListItem => ({
  id: row.id,
  archivedAt: row.archivedAt.toISOString(),
  squadId: row.squadId,
  sprintStartDate: row.sprintStartDate,
  planningSunday: row.planningSunday,
  summary: {
    totalTasks: row.totalTasks,
    carryOverTasks: row.carryOverTasks,
    totalResources: row.totalResources,
  },
});

const toEntry = (row: {
  id: string;
  squadId: string;
  archivedAt: Date;
  sprintStartDate: string;
  planningSunday: string;
  tasksSnapshot: unknown;
  resourcesSnapshot: unknown;
  configSnapshot: unknown;
  totalTasks: number;
  carryOverTasks: number;
  totalResources: number;
}): SprintHistoryEntry => ({
  ...toListItem(row),
  tasks: Array.isArray(row.tasksSnapshot) ? (row.tasksSnapshot as Task[]) : [],
  resources: Array.isArray(row.resourcesSnapshot) ? (row.resourcesSnapshot as Resource[]) : [],
  config: row.configSnapshot as Config,
});

async function handleGET(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access) return forbidden();
  const url = new URL(request.url);
  const requestedSquadId = await resolveRequestedSquadId(
    access,
    url.searchParams.get("squadId"),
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
    return NextResponse.json({ item: toEntry(row) });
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
  return NextResponse.json({ items: rows.map(toListItem) });
}

async function handlePOST(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access) return forbidden();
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
    return await archiveSprint(squadId, tasks, resources, config);
  } catch (error) {
    return toErrorResponse(error, "Could not archive the sprint.", "api.history.post", { squadId });
  }
}

/**
 * Save one archive. When the squad's latest archive already holds exactly this board
 * (a retried Start New Sprint, or a second Restore), that archive is returned instead of a duplicate.
 */
const archiveSprint = async (squadId: string, tasks: Task[], resources: Resource[], config: Config) => {
  const squadExists = await prisma.squad.findUnique({ where: { id: squadId }, select: { id: true } });
  if (!squadExists) {
    return NextResponse.json({ error: `Unknown squad "${squadId}".` }, { status: 400 });
  }

  const latest = await prisma.sprintHistory.findFirst({
    where: { squadId, sprintStartDate: config.sprintStartDate },
    orderBy: { archivedAt: "desc" },
  });
  if (
    latest &&
    isSameArchive(
      {
        sprintStartDate: latest.sprintStartDate,
        tasks: latest.tasksSnapshot,
        resources: latest.resourcesSnapshot,
        config: latest.configSnapshot,
      },
      { sprintStartDate: config.sprintStartDate, tasks, resources, config },
    )
  ) {
    return NextResponse.json({ ok: true, item: toEntry(latest), alreadyArchived: true });
  }

  const entry: SprintHistoryEntry = {
    id: crypto.randomUUID(),
    archivedAt: new Date().toISOString(),
    squadId,
    sprintStartDate: config.sprintStartDate,
    planningSunday: config.planningSunday,
    tasks,
    resources,
    config,
    summary: {
      totalTasks: tasks.length,
      carryOverTasks: tasks.filter((task) => !!task.carryToNextSprint).length,
      totalResources: resources.length,
    },
  };

  // Sprint history is kept in full; nothing is ever pruned.
  await prisma.sprintHistory.create({
    data: {
      id: entry.id,
      squadId,
      archivedAt: new Date(entry.archivedAt),
      sprintStartDate: entry.sprintStartDate,
      planningSunday: entry.planningSunday,
      tasksSnapshot: asJson(tasks),
      resourcesSnapshot: asJson(resources),
      configSnapshot: asJson(config),
      totalTasks: entry.summary.totalTasks,
      carryOverTasks: entry.summary.carryOverTasks,
      totalResources: entry.summary.totalResources,
    },
  });

  return NextResponse.json({ ok: true, item: entry });
}

export const GET = withRoute("api.history.get", "Something went wrong. Please try again.", handleGET);
export const POST = withRoute("api.history.post", "Something went wrong. Please try again.", handlePOST);
