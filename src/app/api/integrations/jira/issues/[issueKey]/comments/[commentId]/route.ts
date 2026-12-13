import { readJsonBody } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/integrations/jira/apiAuth";
import { toErrorResponse } from "@/lib/http/apiError";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { parseJiraIssueKey } from "@/lib/integrations/jira/issueKey";
import { deleteIssueComment, updateIssueComment } from "@/lib/integrations/jira/comments";
import { jiraCommentIdSchema, jiraCommentWriteSchema } from "@/lib/validation/apiBodies";
import { withRoute } from "@/lib/http/apiError";

type CommentContext = { params: Promise<{ issueKey: string; commentId: string }> };

/** Validated issue key + comment id from the path, or null when either is malformed. */
const readTarget = async (context: CommentContext): Promise<{ issueKey: string; commentId: string } | null> => {
  const params = await context.params;
  const issueKey = parseJiraIssueKey(params.issueKey);
  const commentId = jiraCommentIdSchema.safeParse(params.commentId);
  return issueKey && commentId.success ? { issueKey, commentId: commentId.data } : null;
};

const invalidTarget = () =>
  NextResponse.json({ error: "A valid Jira issue key and comment id are required." }, { status: 400 });

/**
 * Edit a Jira comment as the signed-in user (editors only; Jira rejects comments written by someone else).
 * Body: { text: string, mentions?: { accountId, displayName }[] }. Response: { comment }.
 */
async function handlePUT(request: Request, context: CommentContext) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) {
    return authResult.error;
  }
  const target = await readTarget(context);
  if (!target) {
    return invalidTarget();
  }
  const parsed = jiraCommentWriteSchema.safeParse(await readJsonBody(request).catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Comment text is required (max 5000 characters).", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const credentials = await requireJiraApiCredentials(authResult.squadId, authResult.access.email);
    const comment = await updateIssueComment(credentials, target.issueKey, target.commentId, parsed.data);
    return NextResponse.json({ comment });
  } catch (error) {
    return toErrorResponse(error, "Failed to update the Jira comment.", "api.jira");
  }
}

/** Delete a Jira comment as the signed-in user (editors only; Jira rejects comments written by someone else). */
async function handleDELETE(request: Request, context: CommentContext) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) {
    return authResult.error;
  }
  const target = await readTarget(context);
  if (!target) {
    return invalidTarget();
  }

  try {
    const credentials = await requireJiraApiCredentials(authResult.squadId, authResult.access.email);
    await deleteIssueComment(credentials, target.issueKey, target.commentId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toErrorResponse(error, "Failed to delete the Jira comment.", "api.jira");
  }
}

export const PUT = withRoute("api.integrations.jira.issues.issueKey.comments.commentId.put", "Something went wrong. Please try again.", handlePUT);
export const DELETE = withRoute("api.integrations.jira.issues.issueKey.comments.commentId.delete", "Something went wrong. Please try again.", handleDELETE);
