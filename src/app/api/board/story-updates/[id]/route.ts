/**
 * DELETE /api/board/story-updates/[id]: hide an update (soft delete). The writer, the squad's EM or a super admin.
 */
import { NextResponse } from "next/server";
import { canManageSprintFromSession } from "@/lib/access/server";
import { apiError, toErrorResponse, withRoute } from "@/lib/http/apiError";
import { hideStoryUpdate } from "@/lib/storyUpdates/store";
import { requireReadAccess } from "@/lib/tracker";

/** Hide one update. */
async function handleDELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const authResult = await requireReadAccess(request);
  if ("error" in authResult) return authResult.error;
  const { id } = await context.params;
  if (!id || id.length > 200) return apiError(400, "Pick an update.");
  try {
    const canModerate = canManageSprintFromSession(authResult.access, authResult.squadId);
    await hideStoryUpdate(authResult.squadId, id, authResult.access.email, canModerate);
    return NextResponse.json({ id });
  } catch (error) {
    return toErrorResponse(error, "Could not delete the update.", "api.board.storyUpdates.delete");
  }
}

export const DELETE = withRoute("api.board.storyUpdates.delete", "Something went wrong. Please try again.", handleDELETE);
