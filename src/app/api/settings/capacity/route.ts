/** GET/PUT /api/settings/capacity: reserved activities every squad shares. Read: signed in. Save: super admin. */
import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { getSessionAccess, isSuperAdminAccess, unauthenticated } from "@/lib/access/server";
import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { toErrorResponse, withRoute } from "@/lib/http/apiError";
import {
  ACTIVITY_GROUPS,
  ACTIVITY_PER,
  ACTIVITY_TRACKS,
  ACTIVITY_MAX_DAY,
  PERSON_TRACKS,
  ACTIVITY_WHEN,
} from "@/lib/capacity/activities";
import { readCapacitySettings, writeCapacitySettings } from "@/lib/capacity/capacitySettingsStore";

export const dynamic = "force-dynamic";

const levelHoursSchema = z.object({ hours: z.number().finite(), per: z.enum(ACTIVITY_PER) }).nullable();

const settingsSchema = z.object({
  reservedActivities: z
    .array(
      z.object({
        id: z.string().max(60),
        name: z.string().max(80),
        group: z.enum(ACTIVITY_GROUPS),
        tracks: z.array(z.enum(PERSON_TRACKS)).max(PERSON_TRACKS.length).optional(),
        /** Single track sent by a tab opened before several tracks; read when `tracks` is missing. */
        appliesTo: z.enum(ACTIVITY_TRACKS).optional(),
        when: z.enum(ACTIVITY_WHEN),
        day: z.number().int().min(1).max(ACTIVITY_MAX_DAY).optional(),
        notes: z.string().max(300),
        hours: z.object({
          junior: levelHoursSchema,
          senior: levelHoursSchema,
          staff: levelHoursSchema,
          engineeringManager: levelHoursSchema,
          /** Optional so an older open tab can still save (senior EMs then keep the EM hours). */
          seniorEngineeringManager: levelHoursSchema.optional(),
        }),
      }),
    )
    .max(100),
});

/** The shared capacity settings. Every signed-in role may read them. */
async function handleGET() {
  const access = getSessionAccess(await auth());
  if (!access) return unauthenticated();
  try {
    return NextResponse.json(await readCapacitySettings());
  } catch (error) {
    return toErrorResponse(error, "Could not load the capacity settings.", "api.capacity-settings.get");
  }
}

/** Save the shared reserved activities. Super admin only. */
async function handlePUT(request: Request) {
  const access = getSessionAccess(await auth());
  if (!access) return unauthenticated();
  if (!isSuperAdminAccess(access)) {
    return NextResponse.json({ error: "Only a super admin can change the reserved activities." }, { status: 403 });
  }
  let body: z.infer<typeof settingsSchema>;
  try {
    const parsed = settingsSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid reserved activities." }, { status: 400 });
    }
    body = parsed.data;
  } catch (error) {
    return unreadableBodyResponse(error);
  }
  try {
    return NextResponse.json(await writeCapacitySettings(body));
  } catch (error) {
    return toErrorResponse(error, "Could not save the reserved activities.", "api.capacity-settings.put");
  }
}

export const GET = withRoute("api.capacity-settings.get", "Something went wrong. Please try again.", handleGET);
export const PUT = withRoute("api.capacity-settings.put", "Something went wrong. Please try again.", handlePUT);
