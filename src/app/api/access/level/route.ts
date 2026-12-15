/**
 * PUT /api/access/level: set one person's capacity level (Junior, Senior, Staff, Engineering manager, or none).
 * Super admin for anyone; an EM for people whose home squad is the squad they lead and signed into.
 */
import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { auth } from "@/auth";
import { CAPACITY_LEVELS } from "@/lib/capacity/activities";
import { readAccessRegistry, setUserLevel } from "@/lib/access/registry";
import {
  canManageSprintFromSession,
  forbidden,
  getSessionAccess,
  isSuperAdminAccess,
  unauthenticated,
} from "@/lib/access/server";
import { readJsonBody } from "@/lib/http/readJsonBody";
import { apiError, toErrorResponse, withRoute } from "@/lib/http/apiError";
import { invalidateSquadPeopleCache } from "@/lib/planner/squadPeopleClient";

export const dynamic = "force-dynamic";

const levelSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
  level: z.enum(CAPACITY_LEVELS).nullable(),
});

/** Save a person's level. */
async function handlePUT(request: Request) {
  const access = getSessionAccess(await auth());
  if (!access) return unauthenticated();
  try {
    const body = levelSchema.parse(await readJsonBody(request));
    const registry = await readAccessRegistry({ fresh: true });
    const person = registry.users.find((user) => user.email === body.email);
    if (!person || person.deletedAt) return apiError(404, "That person is not in Access.");
    const homeSquadId = person.noHome ? null : person.squadId;
    if (!isSuperAdminAccess(access) && !canManageSprintFromSession(access, homeSquadId)) return forbidden();
    await setUserLevel(body.email, body.level);
    invalidateSquadPeopleCache();
    return NextResponse.json({ email: body.email, level: body.level });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Pick a person and a level." }, { status: 400 });
    }
    return toErrorResponse(error, "Could not save the level.", "api.access.level.put");
  }
}

export const PUT = withRoute("api.access.level.put", "Something went wrong. Please try again.", handlePUT);
