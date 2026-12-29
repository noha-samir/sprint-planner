/**
 * PUT /api/board/blocked-ack { taskId, subtaskKeys }: the EM's "No" to "Make story Blocked?" when a sub-task is
 * blocked. The question stays hidden for everyone until another sub-task gets blocked; the flag stays. The squad's EM
 * or a super admin.
 */
import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { canManageSprintFromSession } from "@/lib/access/server";
import { readJsonBody } from "@/lib/http/readJsonBody";
import { apiError, toErrorResponse, validationError, withRoute } from "@/lib/http/apiError";
import { saveBlockedAck } from "@/lib/storyUpdates/store";
import { requireWriteAccess } from "@/lib/tracker";

const ackSchema = z.object({
  taskId: z.string().trim().min(1).max(200),
  subtaskKeys: z.array(z.string().trim().min(1).max(64)).max(200),
});

/** Save the EM's answer. */
async function handlePUT(request: Request) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) return authResult.error;
  if (!canManageSprintFromSession(authResult.access, authResult.squadId)) {
    return apiError(403, "Only the squad's EM or a super admin answers this.");
  }
  try {
    const body = ackSchema.parse(await readJsonBody(request));
    await saveBlockedAck(authResult.squadId, body.taskId, body.subtaskKeys, authResult.access.email);
    return NextResponse.json({ taskId: body.taskId, subtaskKeys: body.subtaskKeys });
  } catch (error) {
    if (error instanceof ZodError) return validationError(error, "Pick a story.");
    return toErrorResponse(error, "Could not save the answer.", "api.board.blockedAck.put");
  }
}

export const PUT = withRoute("api.board.blockedAck.put", "Something went wrong. Please try again.", handlePUT);
