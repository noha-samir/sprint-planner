/**
 * POST /api/tracker/stories/hours-check (J-1): before a Push, list the hours fields Jira needs for the status changes
 * that are empty, per story and sub-task, so the Push dialog can ask for them. Read-only in Jira. Needs write access.
 * Body: { tasks } (the stories about to be pushed, up to 100). Answer: { stories: TransitionHoursStory[] }.
 */
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import type { Task } from "@/lib/scheduler/types";
import { mapWithConcurrency } from "@/lib/async/mapWithConcurrency";
import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { toErrorResponse, validationError, withRoute } from "@/lib/http/apiError";
import { logHandledError } from "@/lib/logging/logger";
import { hasJiraHoursRules, type TransitionHoursStory } from "@/lib/settings/jiraHoursRules";
import { readJiraHoursRules } from "@/lib/settings/jiraHoursRulesStore";
import { getTracker, readSquadJiraConfig, requireWriteAccess } from "@/lib/tracker";
import { parseJiraHoursCheckBody } from "@/lib/validation/apiBodies";

export const maxDuration = 60;

async function handlePOST(request: Request) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) return authResult.error;

  let tasks: Task[];
  try {
    tasks = parseJiraHoursCheckBody(await readJsonBody(request, 1024 * 1024)).tasks as unknown as Task[];
  } catch (error) {
    if (error instanceof ZodError) return validationError(error, "Invalid hours check payload.");
    return unreadableBodyResponse(error);
  }

  try {
    const rules = await readJiraHoursRules();
    if (!hasJiraHoursRules(rules)) return NextResponse.json({ stories: [] });
    const squadConfig = await readSquadJiraConfig(authResult.squadId);
    const scope = { squadId: authResult.squadId, email: authResult.access.email };
    const tracker = getTracker();
    // A story Jira cannot be read for is left out: its push still reports Jira's own reason.
    const checked = await mapWithConcurrency(tasks, 4, (task) =>
      tracker.stories.checkHours(task, squadConfig, rules, scope).catch((error: unknown) => {
        logHandledError("api.tracker.hours-check.story", error);
        return null;
      }),
    );
    const stories = checked.filter((story): story is TransitionHoursStory => story !== null);
    return NextResponse.json({ stories });
  } catch (error) {
    return toErrorResponse(error, "Could not check the hours in Jira.", "api.tracker.hours-check.post");
  }
}

export const POST = withRoute("api.tracker.hours-check.post", "Something went wrong. Please try again.", handlePOST);
