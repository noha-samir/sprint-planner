/** POST /api/integrations/jira/tasks/[taskId]/push: pushes one task's subtasks to Jira. Needs write access to the squad. */
import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import type { Task } from "@/lib/scheduler/types";
import { requireWriteAccess } from "@/lib/integrations/jira/apiAuth";
import { readSquadJiraConfig } from "@/lib/integrations/jira/configStore";
import { parseJiraSingleTaskBody } from "@/lib/validation/apiBodies";
import { withRoute, validationError, toErrorResponse } from "@/lib/http/apiError";
import { getTracker } from "@/lib/tracker";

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
      return validationError(error, "Invalid push payload.");
    }
    return unreadableBodyResponse(error);
  }

  const task = body.task as unknown as Task;
  if (!task || task.id !== taskId) {
    return NextResponse.json({ error: "Task payload is required and must match the URL id" }, { status: 400 });
  }

  const squadConfig = await readSquadJiraConfig(authResult.squadId);

  try {
    const result = await getTracker().stories.push(task, squadConfig, {
      squadId: authResult.squadId,
      email: authResult.access.email,
    });
    return NextResponse.json(result);
  } catch (error) {
    return toErrorResponse(error, "Failed to push subtasks to Jira", "api.integrations.jira.tasks.taskId.push.post");
  }
}

export const POST = withRoute("api.integrations.jira.tasks.taskId.push.post", "Something went wrong. Please try again.", handlePOST);
