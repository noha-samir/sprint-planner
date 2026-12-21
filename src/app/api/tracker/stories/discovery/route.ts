/**
 * POST /api/tracker/stories/discovery: finds the squad's Jira stories and standalone tasks
 * that are not on the board yet. Needs write access to the squad.
 */
import { readJsonBody, unlessTooLarge, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { z } from "zod";
import { getTracker, requireWriteAccess, readSquadJiraConfig, existingIssueKeySet, resolveHoursForDiscoveredTask, resolveIsEmStory, resolveSquadEmAccountId, resolveSquadPmAccountIds } from "@/lib/tracker";
import type { DiscoveredEmStory } from "@/lib/tracker/shared";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { resolveIsPmStory } from "@/lib/planner/pmStoryFlag";
import { withRoute, validationError, toErrorResponse } from "@/lib/http/apiError";

/** Jira pages through every matching issue (100 a page); a big squad needs more than the default time. */
export const maxDuration = 60;

/** Every story on the board is sent so Jira's matches already there are skipped; no small cap on the board size. */
const MAX_BOARD_STORIES = 10_000;

const discoverEmStoriesSchema = z.object({
  existingIssueKeys: z.array(z.string().max(80)).max(MAX_BOARD_STORIES).optional(),
  existingStoryLinks: z.array(z.string().max(2000)).max(MAX_BOARD_STORIES).optional(),
  plannerResources: z
    .array(z.object({ name: z.string(), type: z.string() }))
    .max(200)
    .optional(),
});

async function handlePOST(request: Request) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) {
    return authResult.error;
  }

  let body;
  try {
    body = discoverEmStoriesSchema.parse(await readJsonBody(request, 1024 * 1024).catch(unlessTooLarge({})));
  } catch (error) {
    if (error instanceof ZodError) {
      return validationError(error, "Invalid discover payload.");
    }
    return unreadableBodyResponse(error);
  }

  const squadConfig = await readSquadJiraConfig(authResult.squadId);
  const existingKeys = existingIssueKeySet([
    ...(body.existingStoryLinks ?? []),
    ...(body.existingIssueKeys ?? []),
  ]);

  try {
    const credentials = await requireJiraApiCredentials(authResult.squadId, authResult.access.email);
    const [emAccountId, pmAccountIds] = await Promise.all([
      resolveSquadEmAccountId(authResult.squadId),
      resolveSquadPmAccountIds(authResult.squadId),
    ]);

    const [storiesResult, standaloneTasks] = await Promise.all([
      getTracker().stories.discoverEmStories(credentials, squadConfig, existingKeys, emAccountId),
      getTracker().stories.discoverStandaloneTasks(credentials, squadConfig, existingKeys, emAccountId),
    ]);

    const seenKeys = new Set(storiesResult.stories.map((s) => s.key));
    const mergedExtra: DiscoveredEmStory[] = standaloneTasks.filter((t) => !seenKeys.has(t.key));
    const allDiscovered = [...storiesResult.stories, ...mergedExtra];

    const plannerResources = body.plannerResources ?? [];

    return NextResponse.json({
      stories: allDiscovered.map((item) => {
        const hours = resolveHoursForDiscoveredTask(
          item.assigneeAccountId ?? null,
          item.estimateSeconds ?? null,
          squadConfig.assigneeMap,
          plannerResources,
        );
        return {
          key: item.key,
          summary: item.summary,
          storyLink: item.storyLink,
          issueType: item.issueType ?? null,
          isEmStory: resolveIsEmStory(emAccountId, item.assigneeAccountId, null),
          isPmStory: resolveIsPmStory(pmAccountIds, item.assigneeAccountId),
          ...hours,
        };
      }),
      warning: storiesResult.warning,
    });
  } catch (error) {
    return toErrorResponse(error, "Failed to search Jira for squad stories", "api.integrations.jira.tasks.discover-em.post");
  }
}

export const POST = withRoute("api.integrations.jira.tasks.discover-em.post", "Something went wrong. Please try again.", handlePOST);
