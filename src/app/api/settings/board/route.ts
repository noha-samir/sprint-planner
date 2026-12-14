/** GET/PUT /api/settings/board: board settings every squad shares (mobile apps, story statuses). Read: signed in. Save: super admin. */
import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { getSessionAccess, isSuperAdminAccess, unauthenticated } from "@/lib/access/server";
import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { toErrorResponse, withRoute } from "@/lib/http/apiError";
import { readBoardSettings, writeBoardSettings } from "@/lib/settings/boardSettingsStore";

export const dynamic = "force-dynamic";

/** Each part is optional: a missing part keeps its saved value. */
const settingsSchema = z
  .object({
    mobileApps: z
      .array(
        z.object({
          id: z.string().max(40),
          name: z.string().max(40),
          hidden: z.boolean(),
        }),
      )
      .max(20)
      .optional(),
    storyStatuses: z
      .array(
        z.object({
          name: z.string().max(60),
          behavesLike: z.string().max(60),
          hiddenByDefault: z.boolean(),
          excludedFromSchedule: z.boolean(),
          /** The saved name this row renames, if any. */
          previousName: z.string().max(60).nullable().optional(),
        }),
      )
      .max(40)
      .optional(),
  })
  .refine((body) => body.mobileApps !== undefined || body.storyStatuses !== undefined);

/** The shared board settings. Every signed-in role may read them. */
async function handleGET() {
  const access = getSessionAccess(await auth());
  if (!access) return unauthenticated();
  try {
    return NextResponse.json(await readBoardSettings());
  } catch (error) {
    return toErrorResponse(error, "Could not load the board settings.", "api.board-settings.get");
  }
}

/** Save the shared board settings. Super admin only. */
async function handlePUT(request: Request) {
  const access = getSessionAccess(await auth());
  if (!access) return unauthenticated();
  if (!isSuperAdminAccess(access)) {
    return NextResponse.json({ error: "Only a super admin can change the board settings." }, { status: 403 });
  }
  let body: z.infer<typeof settingsSchema>;
  try {
    const parsed = settingsSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid board settings." }, { status: 400 });
    }
    body = parsed.data;
  } catch (error) {
    return unreadableBodyResponse(error);
  }
  try {
    return NextResponse.json(await writeBoardSettings(body));
  } catch (error) {
    return toErrorResponse(error, "Could not save the board settings.", "api.board-settings.put");
  }
}

export const GET = withRoute("api.board-settings.get", "Something went wrong. Please try again.", handleGET);
export const PUT = withRoute("api.board-settings.put", "Something went wrong. Please try again.", handlePUT);
