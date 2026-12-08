import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { requireSuperAdminAccess } from "@/lib/integrations/jira/apiAuth";
import { PersonMembershipError, placePersonOnAccessSquad } from "@/lib/planner/personRoster";

const bodySchema = z.object({
  accountId: z.string().trim().min(1).max(200),
  squadId: z.string().trim().min(1).max(80),
});

/** Super admin puts a person on an Access squad with Sprint Planner access off when the row is new. */
export async function PUT(request: Request) {
  const authResult = await requireSuperAdminAccess(request);
  if ("error" in authResult) return authResult.error;
  try {
    const body = bodySchema.parse(await request.json());
    const placed = await placePersonOnAccessSquad(body.accountId, body.squadId);
    return NextResponse.json(placed);
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Choose a squad and a person." }, { status: 400 });
    }
    if (error instanceof PersonMembershipError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Could not add this person to Access.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
