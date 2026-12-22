/**
 * POST /api/tracker/stories/[taskId]/push: pushes one task's subtasks to Jira. Needs write access to the squad.
 * Optional `transitionHours` (J-1): hours typed in the Push dialog, issue key → field → hours.
 */
import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import type { Task } from "@/lib/scheduler/types";
import { getTracker, requireWriteAccess, readSquadJiraConfig } from "@/lib/tracker";
import { parseJiraSingleTaskBody } from "@/lib/validation/apiBodies";
import { withRoute, validationError, toErrorResponse } from "@/lib/http/apiError";
import { normalizeTransitionHoursValues } from "@/lib/settings/jiraHoursRules";
import { readJiraHoursRules } from "@/lib/settings/jiraHoursRulesStore";

async function handlePOST(request: Request, context: { params: Promise<{ taskId: string }> }) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) {
    return authResult.error;
  }

  const { taskId } = await context.params;
  let body;
  let rawBody: unknown;
  try {
    rawBody = await readJsonBody(request);
    body = parseJiraSingleTaskBody(rawBody);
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
  const transitionHours = normalizeTransitionHoursValues((rawBody as { transitionHours?: unknown } | null)?.transitionHours);

  try {
    const hoursRules = await readJiraHoursRules();
    const result = await getTracker().stories.push(
      task,
      squadConfig,
      { squadId: authResult.squadId, email: authResult.access.email },
      { rules: hoursRules, values: transitionHours },
    );
    return NextResponse.json(result);
  } catch (error) {
    return toErrorResponse(error, "Failed to push subtasks to Jira", "api.integrations.jira.tasks.taskId.push.post");
  }
}

export const POST = withRoute("api.integrations.jira.tasks.taskId.push.post", "Something went wrong. Please try again.", handlePOST);
