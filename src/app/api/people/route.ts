import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { canWriteFromSession, type SessionAccess } from "@/lib/access/server";
import { requireReadAccess, requireSuperAdminAccess, requireWriteAccess } from "@/lib/integrations/jira/apiAuth";
import {
  addPersonVacation,
  choosePersonHome,
  deletePersonVacation,
  listDuplicateHomes,
  loadSquadPeople,
  loadVacationOwner,
  PersonMembershipError,
  updatePersonVacation,
} from "@/lib/planner/personRoster";
import { canEditPersonVacation } from "@/lib/planner/vacationAccess";

const membershipError = (error: unknown, fallback: string) => {
  if (error instanceof PersonMembershipError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  const message = error instanceof Error ? error.message : fallback;
  return NextResponse.json({ error: message }, { status: 500 });
};

/** Home people, borrows, vacations, and unresolved duplicate accounts for the open squad. */
export async function GET(request: Request) {
  const authResult = await requireReadAccess(request);
  if ("error" in authResult) return authResult.error;
  try {
    const url = new URL(request.url);
    const canSeeDuplicates = authResult.access.globalAdmin || authResult.access.role === "super_admin";
    if (url.searchParams.get("part") === "duplicates") {
      if (!canSeeDuplicates) return NextResponse.json({ duplicates: [] });
      return NextResponse.json({ duplicates: await listDuplicateHomes() });
    }
    const roster = await loadSquadPeople(authResult.squadId, { includeDuplicates: false });
    return NextResponse.json(roster);
  } catch (error) {
    return membershipError(error, "Failed to load people");
  }
}

const homeSchema = z.object({
  accountId: z.string().trim().min(1).max(200),
  squadId: z.string().trim().min(1).max(80),
});

const vacationSchema = z.object({
  accountId: z.string().trim().min(1).max(200),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const vacationPatchSchema = vacationSchema.extend({
  id: z.string().trim().min(1).max(80),
});

const vacationActor = (access: SessionAccess, squadId: string) => ({
  role: access.role,
  globalAdmin: access.globalAdmin,
  squadRole: access.squadRoles[squadId] ?? null,
  canWrite: canWriteFromSession(access, squadId),
  accountId: access.jiraAccountId ?? null,
});

/** Super admin picks which squad owns an account that was saved on more than one squad. */
export async function PUT(request: Request) {
  const authResult = await requireSuperAdminAccess(request);
  if ("error" in authResult) return authResult.error;
  try {
    const body = homeSchema.parse(await request.json());
    await choosePersonHome(body.accountId, body.squadId);
    return NextResponse.json({ duplicates: await listDuplicateHomes() });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Pick a person and a home squad." }, { status: 400 });
    }
    return membershipError(error, "Failed to set the home squad");
  }
}

/** EM or super admin adds days off for anyone. An editor adds days off only for their own account. */
export async function POST(request: Request) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) return authResult.error;
  try {
    const body = vacationSchema.parse(await request.json());
    if (!canEditPersonVacation(vacationActor(authResult.access, authResult.squadId), body.accountId)) {
      return NextResponse.json({ error: "You can edit days off only for yourself." }, { status: 403 });
    }
    const created = await addPersonVacation(authResult.squadId, body.accountId, body.startDate, body.endDate);
    return NextResponse.json({
      id: created.id,
      startDate: created.startDate,
      endDate: created.endDate,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Enter a start date and an end date." }, { status: 400 });
    }
    return membershipError(error, "Failed to save days off");
  }
}

/** Change the dates of one vacation the caller is allowed to edit. */
export async function PATCH(request: Request) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) return authResult.error;
  try {
    const body = vacationPatchSchema.parse(await request.json());
    const owner = await loadVacationOwner(body.id);
    if (!owner || owner.squadId !== authResult.squadId) {
      return NextResponse.json({ error: "That vacation is not on this squad." }, { status: 404 });
    }
    if (owner.accountId !== body.accountId) {
      return NextResponse.json({ error: "That vacation is not for this person." }, { status: 400 });
    }
    if (!canEditPersonVacation(vacationActor(authResult.access, authResult.squadId), owner.accountId)) {
      return NextResponse.json({ error: "You can edit days off only for yourself." }, { status: 403 });
    }
    const updated = await updatePersonVacation(authResult.squadId, body.id, body.startDate, body.endDate);
    return NextResponse.json({
      id: updated.id,
      startDate: updated.startDate,
      endDate: updated.endDate,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Enter a start date and an end date." }, { status: 400 });
    }
    return membershipError(error, "Failed to update days off");
  }
}

/** Remove one vacation the caller is allowed to edit. */
export async function DELETE(request: Request) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) return authResult.error;
  const vacationId = new URL(request.url).searchParams.get("id") ?? "";
  try {
    const owner = await loadVacationOwner(vacationId);
    if (!owner || owner.squadId !== authResult.squadId) {
      return NextResponse.json({ error: "That vacation is not on this squad." }, { status: 404 });
    }
    if (!canEditPersonVacation(vacationActor(authResult.access, authResult.squadId), owner.accountId)) {
      return NextResponse.json({ error: "You can edit days off only for yourself." }, { status: 403 });
    }
    await deletePersonVacation(authResult.squadId, vacationId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return membershipError(error, "Failed to remove days off");
  }
}
