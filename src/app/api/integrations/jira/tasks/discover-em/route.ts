import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { z } from "zod";
import { requireWriteAccess } from "@/lib/integrations/jira/apiAuth";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { readSquadJiraConfig } from "@/lib/integrations/jira/configStore";
import { JiraApiError } from "@/lib/integrations/jira/client";
import {
  discoverEmStoriesFromJira,
  discoverStandaloneTasksFromJira,
  existingIssueKeySet,
  type DiscoveredEmStory,
} from "@/lib/integrations/jira/discoverEmStories";
import { resolveHoursForDiscoveredTask } from "@/lib/integrations/jira/pullFromJira";
import { resolveIsEmStory } from "@/lib/integrations/jira/emStoryFlag";
import { resolveIsPmStory } from "@/lib/planner/pmStoryFlag";
import { resolveSquadEmAccountId } from "@/lib/integrations/jira/squadEmAccount";
import { resolveSquadPmAccountIds } from "@/lib/integrations/jira/squadPmNames";
import { withRoute } from "@/lib/http/apiError";

const discoverEmStoriesSchema = z.object({
  existingIssueKeys: z.array(z.string().max(80)).max(500).optional(),
  existingStoryLinks: z.array(z.string().max(2000)).max(500).optional(),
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
    body = discoverEmStoriesSchema.parse(await readJsonBody(request).catch(() => ({})));
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Invalid discover payload.", details: error.flatten() },
        { status: 400 },
      );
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
      discoverEmStoriesFromJira(credentials, squadConfig, existingKeys, emAccountId),
      discoverStandaloneTasksFromJira(credentials, squadConfig, existingKeys, emAccountId),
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
      truncated: storiesResult.truncated,
      warning: storiesResult.warning,
    });
  } catch (error) {
    if (error instanceof JiraApiError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to search Jira for squad stories" }, { status: 500 });
  }
}

export const POST = withRoute("api.integrations.jira.tasks.discover-em.post", "Something went wrong. Please try again.", handlePOST);
