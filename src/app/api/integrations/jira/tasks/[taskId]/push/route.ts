import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import type { Task } from "@/lib/scheduler/types";
import { requireWriteAccess } from "@/lib/integrations/jira/apiAuth";
import { readSquadJiraConfig } from "@/lib/integrations/jira/configStore";
import { JiraApiError } from "@/lib/integrations/jira/client";
import { syncTaskToJira } from "@/lib/integrations/jira/pushSubtasks";
import { parseJiraSingleTaskBody } from "@/lib/validation/apiBodies";
import { withRoute } from "@/lib/http/apiError";

async function handlePOST(request: Request, context: { params: Promise<{ taskId: string }> }) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) {
    return authResult.error;
  }

  const { taskId } = await context.params;
  let body;
  try {
    body = parseJiraSingleTaskBody(await readJsonBody(request));
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Invalid push payload.", details: error.flatten() },
        { status: 400 },
      );
    }
    return unreadableBodyResponse(error);
  }

  const task = body.task as unknown as Task;
  if (!task || task.id !== taskId) {
    return NextResponse.json({ error: "Task payload is required and must match the URL id" }, { status: 400 });
  }

  const squadConfig = await readSquadJiraConfig(authResult.squadId);

  try {
    const result = await syncTaskToJira(task, squadConfig);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof JiraApiError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to push subtasks to Jira" }, { status: 500 });
  }
}

export const POST = withRoute("api.integrations.jira.tasks.taskId.push.post", "Something went wrong. Please try again.", handlePOST);
