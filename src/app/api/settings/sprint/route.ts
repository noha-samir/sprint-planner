import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { getSessionAccess, unauthenticated } from "@/lib/access/server";
import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { readSharedSprintSettings, writeSharedSprintSettings } from "@/lib/planner/sprintSettingsStore";
import { withRoute, toErrorResponse } from "@/lib/http/apiError";

const settingsSchema = z.object({
  hoursPerDay: z.number().int(),
  /** Optional so an older open tab can still save; it then keeps the saved value. */
  devHoursPerDay: z.number().int().optional(),
  workdayStartHour: z.number().int(),
  sprintWorkingDays: z.number().int(),
  defaultReleaseStrategy: z.enum(["earliestStoriesFirst", "latestReleaseOnly"]),
  holidays: z.array(z.string().max(10)).max(366),
  /** Optional (older open tabs): missing values keep the saved ones. */
  weekendDays: z.array(z.number().int()).max(7).optional(),
  releaseCutoffHour: z.number().int().optional(),
  nextDayReleaseHour: z.number().int().optional(),
  /** Apply to every squad's current sprint now, or only from each squad's next sprint. */
  apply: z.enum(["now", "next_sprint"]),
});

/** Shared sprint settings and holiday calendar. Every signed-in role may read them. */
async function handleGET() {
  const access = getSessionAccess(await auth());
  if (!access) return unauthenticated();
  try {
    return NextResponse.json(await readSharedSprintSettings());
  } catch (error) {
    return toErrorResponse(error, "Could not load the sprint settings.", "api.sprint-settings.get");
  }
}

/** Save the shared sprint settings. Super admin only. */
async function handlePUT(request: Request) {
  const access = getSessionAccess(await auth());
  if (!access) return unauthenticated();
  if (access.role !== "super_admin" && !access.globalAdmin) {
    return NextResponse.json({ error: "Only a super admin can change the sprint settings." }, { status: 403 });
  }
  let body: z.infer<typeof settingsSchema>;
  try {
    const parsed = settingsSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid sprint settings." }, { status: 400 });
    }
    body = parsed.data;
  } catch (error) {
    return unreadableBodyResponse(error);
  }
  try {
    const { apply, devHoursPerDay, weekendDays, releaseCutoffHour, nextDayReleaseHour, ...rest } = body;
    const needsSaved =
      devHoursPerDay === undefined ||
      weekendDays === undefined ||
      releaseCutoffHour === undefined ||
      nextDayReleaseHour === undefined;
    const saved = needsSaved ? await readSharedSprintSettings() : null;
    const settings = {
      ...rest,
      devHoursPerDay: devHoursPerDay ?? saved!.devHoursPerDay,
      weekendDays: weekendDays ?? saved!.weekendDays,
      releaseCutoffHour: releaseCutoffHour ?? saved!.releaseCutoffHour,
      nextDayReleaseHour: nextDayReleaseHour ?? saved!.nextDayReleaseHour,
    };
    const result = await writeSharedSprintSettings(settings, apply);
    return NextResponse.json(result);
  } catch (error) {
    return toErrorResponse(error, "Could not save the sprint settings.", "api.sprint-settings.put");
  }
}

export const GET = withRoute("api.sprint-settings.get", "Something went wrong. Please try again.", handleGET);
export const PUT = withRoute("api.sprint-settings.put", "Something went wrong. Please try again.", handlePUT);
