/**
 * Updates log (each story's last touch point) for the open squad.
 * GET: the squad's visible updates (newest first) and the EM's answers to "Make story Blocked?".
 * POST { taskId, text }: add an update (up to 280 characters). Anyone signed in to the squad, reviewers included.
 */
import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { readJsonBody } from "@/lib/http/readJsonBody";
import { toErrorResponse, validationError, withRoute } from "@/lib/http/apiError";
import { STORY_UPDATE_MAX_LENGTH } from "@/lib/storyUpdates/shared";
import { addStoryUpdate, listStoryUpdates } from "@/lib/storyUpdates/store";
import { requireReadAccess } from "@/lib/tracker";

const addSchema = z.object({
  taskId: z.string().trim().min(1).max(200),
  text: z.string().max(STORY_UPDATE_MAX_LENGTH * 2),
});

/** List the squad's updates. */
async function handleGET(request: Request) {
  const authResult = await requireReadAccess(request);
  if ("error" in authResult) return authResult.error;
  try {
    return NextResponse.json(await listStoryUpdates(authResult.squadId));
  } catch (error) {
    return toErrorResponse(error, "Could not load the updates.", "api.board.storyUpdates.get");
  }
}

/** Add one update. */
async function handlePOST(request: Request) {
  const authResult = await requireReadAccess(request);
  if ("error" in authResult) return authResult.error;
  try {
    const body = addSchema.parse(await readJsonBody(request));
    const update = await addStoryUpdate(authResult.squadId, body.taskId, body.text, authResult.access.email);
    return NextResponse.json({ update });
  } catch (error) {
    if (error instanceof ZodError) {
      return validationError(error, `Pick a story and write up to ${STORY_UPDATE_MAX_LENGTH} characters.`);
    }
    return toErrorResponse(error, "Could not save the update.", "api.board.storyUpdates.post");
  }
}

export const GET = withRoute("api.board.storyUpdates.get", "Something went wrong. Please try again.", handleGET);
export const POST = withRoute("api.board.storyUpdates.post", "Something went wrong. Please try again.", handlePOST);
