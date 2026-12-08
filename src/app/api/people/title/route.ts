import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { personTitleOrNull } from "@/lib/access/personTitle";
import { requireSuperAdminAccess } from "@/lib/integrations/jira/apiAuth";
import { PersonMembershipError, savePersonTitle } from "@/lib/planner/personRoster";

const bodySchema = z.object({
  accountId: z.string().trim().min(1).max(200),
  title: z.string().transform((value, ctx) => {
    const title = personTitleOrNull(value);
    if (!title) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Choose a title." });
      return z.NEVER;
    }
    return title;
  }),
});

/** Super admin sets the Access title used to group this person. */
export async function PUT(request: Request) {
  const authResult = await requireSuperAdminAccess(request);
  if ("error" in authResult) return authResult.error;
  try {
    const body = bodySchema.parse(await request.json());
    await savePersonTitle(authResult.squadId, body.accountId, body.title);
    return NextResponse.json({ title: body.title });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Choose a title." }, { status: 400 });
    }
    if (error instanceof PersonMembershipError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Could not save the title";
    return NextResponse.json({ error: message }, { status: 500 });
  }
};
