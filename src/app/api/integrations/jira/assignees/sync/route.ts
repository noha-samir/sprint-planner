import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { requirePeopleEditor, requireSuperAdminAccess } from "@/lib/integrations/jira/apiAuth";
import { syncAssigneeNamesFromJira } from "@/lib/integrations/jira/autoAssigneeMap";
import { JiraApiError } from "@/lib/integrations/jira/client";
import { prisma } from "@/lib/db/prisma";
import { z } from "zod";

const bodySchema = z.object({
  names: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
});

/**
 * Sync planner names to Jira account ids.
 * A name list syncs only those people. An empty body re-syncs the whole squad and stays super-admin only.
 */
export async function POST(request: Request) {
  let body: z.infer<typeof bodySchema> = {};
  try {
    const raw = await request.json().catch(() => ({}));
    body = bodySchema.parse(raw ?? {});
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Invalid sync payload.", details: error.flatten() },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const names = Array.isArray(body.names) ? body.names : [];
  const authResult = names.length > 0
    ? await requirePeopleEditor(request)
    : await requireSuperAdminAccess(request);
  if ("error" in authResult) {
    return authResult.error;
  }

  try {
    const hints = names.length > 0
      ? names.map((name) => ({ name }))
      : (await prisma.resource.findMany({
          where: { squadId: authResult.squadId },
          select: { name: true },
        })).map((row) => ({ name: row.name }));

    const result = await syncAssigneeNamesFromJira(authResult.squadId, hints, {
      replaceAll: names.length === 0,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof JiraApiError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[jira/assignees/sync]", error);
    const message = error instanceof Error ? error.message : "Failed to sync Jira accounts";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
