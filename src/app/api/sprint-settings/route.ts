import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { forbidden, getSessionAccess } from "@/lib/access/server";
import { publicErrorResponse } from "@/lib/http/publicErrorResponse";
import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { readSharedSprintSettings, writeSharedSprintSettings } from "@/lib/planner/sprintSettingsStore";
import { withRoute } from "@/lib/http/apiError";

const settingsSchema = z.object({
  hoursPerDay: z.number().int(),
  workdayStartHour: z.number().int(),
  sprintWorkingDays: z.number().int(),
  defaultReleaseStrategy: z.enum(["earliestStoriesFirst", "latestReleaseOnly"]),
  holidays: z.array(z.string().max(10)).max(366),
  /** Apply to every squad's current sprint now, or only from each squad's next sprint. */
  apply: z.enum(["now", "next_sprint"]),
});

/** Shared sprint settings and holiday calendar. Every signed-in role may read them. */
async function handleGET() {
  const access = getSessionAccess(await auth());
  if (!access) return forbidden();
  try {
    return NextResponse.json(await readSharedSprintSettings());
  } catch (error) {
    return publicErrorResponse(error, "Could not load the sprint settings.", {
      event: "sprint_settings_get_failed",
      status: 503,
    });
  }
}

/** Save the shared sprint settings. Super admin only. */
async function handlePUT(request: Request) {
  const access = getSessionAccess(await auth());
  if (!access || (access.role !== "super_admin" && !access.globalAdmin)) {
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
    const { apply, ...settings } = body;
    const result = await writeSharedSprintSettings(settings, apply);
    return NextResponse.json(result);
  } catch (error) {
    return publicErrorResponse(error, "Could not save the sprint settings.", {
      event: "sprint_settings_save_failed",
    });
  }
}

export const GET = withRoute("api.sprint-settings.get", "Something went wrong. Please try again.", handleGET);
export const PUT = withRoute("api.sprint-settings.put", "Something went wrong. Please try again.", handlePUT);
