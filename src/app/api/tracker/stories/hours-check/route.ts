/**
 * POST /api/tracker/stories/hours-check: the check before a Push (read only in Jira; needs write access).
 * `stories` (J-1): the empty hours fields Jira needs for the status changes, per story and sub-task, for the Push
 * dialog to ask. `problems`: what would stop the Push (Jira offers no way to a status, a sub-task can't reach its final
 * status, or the story could not be read); any problem blocks the whole Push.
 * Body: { tasks } (the stories about to be pushed, up to 100). Answer: { stories: TransitionHoursStory[], problems }.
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
import { parseJiraIssueKey, type PushProblem } from "@/lib/tracker/shared";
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
    const squadConfig = await readSquadJiraConfig(authResult.squadId);
    const scope = { squadId: authResult.squadId, email: authResult.access.email };
    const tracker = getTracker();
    const checkRules = hasJiraHoursRules(rules);
    // A story Jira cannot be read for is a problem too: nothing is pushed until it can be checked.
    const checked = await mapWithConcurrency(tasks, 4, async (task) => {
      try {
        const [hours, problems] = await Promise.all([
          checkRules ? tracker.stories.checkHours(task, squadConfig, rules, scope) : Promise.resolve(null),
          tracker.stories.checkPush(task, squadConfig, scope),
        ]);
        return { hours, problems };
      } catch (error) {
        logHandledError("api.tracker.hours-check.story", error);
        const parentKey = parseJiraIssueKey(task.storyLink) ?? "";
        const problem: PushProblem = {
          taskId: task.id,
          parentKey,
          issueKey: parentKey,
          issueLabel: "Story",
          fromStatus: "",
          toStatus: task.status,
          available: [],
          reason: "Could not check this story in Jira. Try again in a moment.",
        };
        return { hours: null, problems: [problem] };
      }
    });
    const stories = checked.map((row) => row.hours).filter((story): story is TransitionHoursStory => story !== null);
    const problems = checked.flatMap((row) => row.problems);
    return NextResponse.json({ stories, problems });
  } catch (error) {
    return toErrorResponse(error, "Could not check the hours in Jira.", "api.tracker.hours-check.post");
  }
}

export const POST = withRoute("api.tracker.hours-check.post", "Something went wrong. Please try again.", handlePOST);
