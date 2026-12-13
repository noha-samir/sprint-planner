import { readJsonBody } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { isSuperAdminAccess } from "@/lib/access/server";
import { requireReadAccess, requireSuperAdminAccess } from "@/lib/tracker";
import { choosePersonHome, listDuplicateHomes, loadSquadPeople } from "@/lib/planner/personRoster";
import { withRoute, toErrorResponse } from "@/lib/http/apiError";

const membershipError = (error: unknown, fallback: string) =>
  toErrorResponse(error, fallback, "api.people");

/** Home people, borrows, vacations, and unresolved duplicate accounts for the open squad. */
async function handleGET(request: Request) {
  const authResult = await requireReadAccess(request);
  if ("error" in authResult) return authResult.error;
  try {
    const url = new URL(request.url);
    const canSeeDuplicates = isSuperAdminAccess(authResult.access);
    if (url.searchParams.get("part") === "duplicates") {
      if (!canSeeDuplicates) return NextResponse.json({ duplicates: [] });
      return NextResponse.json({ duplicates: await listDuplicateHomes() });
    }
    const roster = await loadSquadPeople(authResult.squadId, { includeDuplicates: false });
    return NextResponse.json(roster);
  } catch (error) {
    return membershipError(error, "Failed to load people");
  }
}

const homeSchema = z.object({
  accountId: z.string().trim().min(1).max(200),
  squadId: z.string().trim().min(1).max(80),
});

/** Super admin picks which squad owns an account that was saved on more than one squad. */
async function handlePUT(request: Request) {
  const authResult = await requireSuperAdminAccess(request);
  if ("error" in authResult) return authResult.error;
  try {
    const body = homeSchema.parse(await readJsonBody(request));
    await choosePersonHome(body.accountId, body.squadId);
    return NextResponse.json({ duplicates: await listDuplicateHomes() });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Pick a person and a home squad." }, { status: 400 });
    }
    return membershipError(error, "Failed to set the home squad");
  }
}

export const GET = withRoute("api.people.get", "Something went wrong. Please try again.", handleGET);
export const PUT = withRoute("api.people.put", "Something went wrong. Please try again.", handlePUT);

/** Old vacation methods on /api/people, kept so open tabs keep working: see /api/people/vacations. */
export { POST, PATCH, DELETE } from "@/app/api/people/vacations/route";
