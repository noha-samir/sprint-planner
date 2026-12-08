import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { requirePeopleEditor } from "@/lib/integrations/jira/apiAuth";
import { JiraApiError } from "@/lib/integrations/jira/client";
import { syncPersonAccountByName } from "@/lib/integrations/jira/syncPersonAccount";

const bodySchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().toLowerCase().email().max(320).optional(),
});

/** Look up one person in Jira by name and link that account on People and Access. */
export async function POST(request: Request) {
  const authResult = await requirePeopleEditor(request);
  if ("error" in authResult) return authResult.error;
  try {
    const body = bodySchema.parse(await request.json());
    const result = await syncPersonAccountByName(authResult.squadId, body.name, body.email);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Enter a person name." }, { status: 400 });
    }
    if (error instanceof JiraApiError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const status = typeof (error as { status?: number }).status === "number" ? (error as { status: number }).status : 500;
    const message = error instanceof Error ? error.message : "Could not sync this person from Jira.";
    return NextResponse.json({ error: message }, { status });
  }
};
