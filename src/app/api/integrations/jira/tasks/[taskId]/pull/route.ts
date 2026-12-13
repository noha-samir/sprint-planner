/** POST /api/integrations/jira/tasks/[taskId]/pull: refreshes one task from its Jira story. Needs write access to the squad. */
import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import type { Task } from "@/lib/scheduler/types";
import { requireWriteAccess } from "@/lib/integrations/jira/apiAuth";
import { loadPullContext, pullFailureResponse } from "@/lib/integrations/jira/pullContext";
import { parseJiraSingleTaskBody } from "@/lib/validation/apiBodies";
import { withRoute, validationError } from "@/lib/http/apiError";
import { getTracker } from "@/lib/tracker";

async function handlePOST(request: Request, context: { params: Promise<{ taskId: string }> }) {
  try {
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
        return validationError(error, "Invalid pull payload.");
      }
      return unreadableBodyResponse(error);
    }

    const task = body.task as unknown as Task;
    if (!task || task.id !== taskId) {
      return NextResponse.json({ error: "Task payload is required and must match the URL id" }, { status: 400 });
    }

    const { squadConfig, emAccountId, pmAccountIds } = await loadPullContext(authResult.squadId);
    const plannerPeople = body.plannerPeople ?? body.plannerNames ?? [];
    const result = await getTracker().stories.pull(task, squadConfig, plannerPeople, emAccountId, pmAccountIds, {
      squadId: authResult.squadId,
      email: authResult.access.email,
    });
    return NextResponse.json(result);
  } catch (error) {
    return pullFailureResponse(error);
  }
}

export const POST = withRoute("api.integrations.jira.tasks.taskId.pull.post", "Something went wrong. Please try again.", handlePOST);
