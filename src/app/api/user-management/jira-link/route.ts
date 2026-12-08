import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { linkAccessEmailToJira } from "@/lib/access/linkAccessEmail";
import { PlannerAccessCheckError } from "@/lib/access/verifyPlannerAccess";
import { requireSuperAdminAccess } from "@/lib/integrations/jira/apiAuth";
import { JiraApiError } from "@/lib/integrations/jira/jiraErrors";

const bodySchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
  jiraLink: z.string().trim().max(500).optional(),
});

/** Super admin links an Access email to a Jira account so Sprint Planner access can be turned on. */
export async function POST(request: Request) {
  const authResult = await requireSuperAdminAccess(request);
  if ("error" in authResult) return authResult.error;
  try {
    const body = bodySchema.parse(await request.json());
    const linked = await linkAccessEmailToJira(
      body.email,
      authResult.squadId,
      body.jiraLink?.trim() || null,
      authResult.access.email,
    );
    return NextResponse.json(linked);
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
    }
    if (error instanceof PlannerAccessCheckError || error instanceof JiraApiError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Could not link the Jira account.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
