/**
 * PUT /api/people/one-to-one-day: set a home person's 1-1 day on the open squad (a working day number of the
 * sprint, or null for the default: the last working day of the sprint's first week). The squad's EM or a super admin.
 */
import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { canManageSprintFromSession } from "@/lib/access/server";
import { ACTIVITY_MAX_DAY } from "@/lib/capacity/activities";
import { readJsonBody } from "@/lib/http/readJsonBody";
import { toErrorResponse, withRoute } from "@/lib/http/apiError";
import { setPersonOneToOneDay } from "@/lib/people";
import { requireWriteAccess } from "@/lib/tracker";

const oneToOneDaySchema = z.object({
  accountId: z.string().trim().min(1).max(200),
  day: z.number().int().min(1).max(ACTIVITY_MAX_DAY).nullable(),
});

/** Save one home person's 1-1 day. */
async function handlePUT(request: Request) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) return authResult.error;
  if (!canManageSprintFromSession(authResult.access, authResult.squadId)) {
    return NextResponse.json({ error: "Only the squad's EM or a super admin sets 1-1 days." }, { status: 403 });
  }
  try {
    const body = oneToOneDaySchema.parse(await readJsonBody(request));
    await setPersonOneToOneDay(authResult.squadId, body.accountId, body.day);
    return NextResponse.json({ accountId: body.accountId, day: body.day });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: `Pick a person and a day from 1 to ${ACTIVITY_MAX_DAY}.` }, { status: 400 });
    }
    return toErrorResponse(error, "Could not save the 1-1 day.", "api.people.oneToOneDay.put");
  }
}

export const PUT = withRoute("api.people.oneToOneDay.put", "Something went wrong. Please try again.", handlePUT);
