/**
 * POST /api/integrations/jira/sprints/add: adds stories to an open Jira sprint, grouped by project.
 * Returns sprint choices when a project has more than one open sprint. Needs write access to the squad.
 */
import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { requireWriteAccess } from "@/lib/integrations/jira/apiAuth";
import { JiraApiError } from "@/lib/integrations/jira/client";
import { projectKeyFromIssueKey } from "@/lib/integrations/jira/issueKey";
import { partitionJiraSprintAdd, type OpenJiraSprint } from "@/lib/integrations/jira/jiraSprint";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { withRoute, validationError, toErrorResponse } from "@/lib/http/apiError";
import { getTracker } from "@/lib/tracker";

const addSprintSchema = z.object({
  tasks: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(128),
        storyName: z.string().max(500).optional(),
        storyLink: z.string().max(2000).optional(),
        jiraSprintState: z.enum(["active", "future", "closed", "none"]).nullable().optional(),
      }),
    )
    .min(1)
    .max(500),
  sprintIdByProject: z.record(z.string().trim().min(1).max(32), z.number().int().positive()).optional(),
});

async function handlePOST(request: Request) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) {
    return authResult.error;
  }

  let body: z.infer<typeof addSprintSchema>;
  try {
    body = addSprintSchema.parse(await readJsonBody(request));
  } catch (error) {
    if (error instanceof ZodError) {
      return validationError(error, "Invalid Jira sprint payload.");
    }
    return unreadableBodyResponse(error);
  }

  const { eligible, skipped } = partitionJiraSprintAdd(
    body.tasks.map((task) => ({
      id: task.id,
      storyName: task.storyName ?? "",
      storyLink: task.storyLink ?? "",
      jiraSprintState: task.jiraSprintState ?? null,
    })),
  );

  const added: Array<{ taskId: string; storyName: string; jiraSprintId: number; jiraSprintName: string }> = [];
  const failed: Array<{ taskId: string; storyName: string; reason: string }> = [];
  const choices: Array<{ projectKey: string; storyCount: number; sprints: OpenJiraSprint[] }> = [];
  if (eligible.length === 0) {
    return NextResponse.json({ added, skipped });
  }

  let credentials;
  try {
    credentials = await requireJiraApiCredentials(authResult.squadId, authResult.access.email);
  } catch (error) {
    return toErrorResponse(error, "Jira is not available for this squad.", "api.integrations.jira.sprints.add.post");
  }

  const byProject = new Map<string, typeof eligible>();
  for (const row of eligible) {
    const projectKey = projectKeyFromIssueKey(row.issueKey);
    if (!projectKey) {
      failed.push({ taskId: row.taskId, storyName: row.storyName, reason: "No Jira project on the issue key" });
      continue;
    }
    const group = byProject.get(projectKey) ?? [];
    group.push(row);
    byProject.set(projectKey, group);
  }

  for (const [projectKey, rows] of byProject) {
    let openSprints: OpenJiraSprint[];
    try {
      openSprints = await getTracker().sprints.listOpen(credentials, projectKey);
    } catch (error) {
      const reason = error instanceof JiraApiError ? error.message : "Could not read the open Jira sprint";
      for (const row of rows) failed.push({ taskId: row.taskId, storyName: row.storyName, reason });
      continue;
    }
    if (openSprints.length === 0) {
      for (const row of rows) {
        failed.push({ taskId: row.taskId, storyName: row.storyName, reason: "Jira has no open sprint for this project." });
      }
      continue;
    }
    const requestedId = body.sprintIdByProject?.[projectKey];
    const sprint = requestedId
      ? openSprints.find((item) => item.jiraSprintId === requestedId)
      : openSprints.length === 1
        ? openSprints[0]
        : undefined;
    if (!sprint) {
      if (requestedId) {
        for (const row of rows) {
          failed.push({ taskId: row.taskId, storyName: row.storyName, reason: "That sprint is not open in Jira." });
        }
      } else {
        choices.push({ projectKey, storyCount: rows.length, sprints: openSprints });
      }
      continue;
    }

    const markAdded = (row: (typeof rows)[number]) =>
      added.push({
        taskId: row.taskId,
        storyName: row.storyName,
        jiraSprintId: sprint.jiraSprintId,
        jiraSprintName: sprint.jiraSprintName,
      });
    // One Jira call per batch of stories; if a batch is rejected, retry its stories one by one
    // so each failure is reported against the right story.
    const batchSize = getTracker().sprints.moveBatchSize;
    for (let start = 0; start < rows.length; start += batchSize) {
      const batch = rows.slice(start, start + batchSize);
      try {
        await getTracker().sprints.moveIssues(credentials, sprint.jiraSprintId, batch.map((row) => row.issueKey));
        batch.forEach(markAdded);
        continue;
      } catch {
        // Fall through to one by one.
      }
      for (const row of batch) {
        try {
          await getTracker().sprints.moveIssue(credentials, sprint.jiraSprintId, row.issueKey);
          markAdded(row);
        } catch (error) {
          const reason = error instanceof JiraApiError ? error.message : "Could not add the Jira sprint";
          failed.push({ taskId: row.taskId, storyName: row.storyName, reason });
        }
      }
    }
  }

  return NextResponse.json({
    added,
    skipped: [...skipped, ...failed],
    ...(choices.length > 0 ? { choices } : {}),
  });
}

export const POST = withRoute("api.integrations.jira.sprints.add.post", "Something went wrong. Please try again.", handlePOST);
