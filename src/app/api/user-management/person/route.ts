import { readJsonBody } from "@/lib/http/readJsonBody";
import { publicErrorMessage } from "@/lib/http/publicErrorResponse";
import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { auth } from "@/auth";
import { AccessPersonError, createOrUpdateAccessPerson } from "@/lib/access/createAccessPerson";
import { PERSON_TITLES } from "@/lib/access/personTitle";
import {
  assertActiveSuperAdminRemains,
  readAccessSnapshot,
  softDeleteAccessUser,
} from "@/lib/access/registry";
import { bumpSessionVersions } from "@/lib/authz/sessionRevocation";
import { PublicError } from "@/lib/http/publicError";
import { forbidden, getSessionAccess } from "@/lib/access/server";
import { invalidateSquadPeopleCache } from "@/lib/planner/squadPeopleClient";
import { withRoute } from "@/lib/http/apiError";
import { trackBoardVersions } from "@/lib/planner/boardVersion";

const personSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
  previousEmail: z.string().trim().toLowerCase().email().max(320).nullable().optional(),
  jiraDisplayName: z.string().trim().min(1).max(200),
  title: z.enum(PERSON_TITLES),
  homeSquadId: z.string().trim().max(64).nullable().optional(),
  followSquadIds: z.array(z.string().trim().max(64)).max(50).optional(),
  noHome: z.boolean().optional(),
  superAdmin: z.boolean().optional(),
  plannerAccess: z.boolean().optional(),
  accountId: z.string().trim().max(128).nullable().optional(),
  credentialSquadId: z.string().trim().min(1).max(64),
});

/** People are only ever soft-deleted (listed under Removed, can be restored). */
const deletePersonSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
});

/** Super admin adds or updates a person in Access Control (Jira name verified). */
async function handlePOST(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access || access.role !== "super_admin") return forbidden();
  try {
    const body = personSchema.parse(await readJsonBody(request));
    const emails = [body.email, body.previousEmail ?? ""].filter(Boolean);
    await assertActiveSuperAdminRemains(emails, Boolean(body.superAdmin) && body.plannerAccess !== false);
    const before = await readAccessSnapshot(body.previousEmail ?? body.email);
    const { result, boardVersions } = await trackBoardVersions(() => createOrUpdateAccessPerson(body));
    invalidateSquadPeopleCache();
    const emailChanged = Boolean(body.previousEmail) && body.previousEmail !== body.email;
    if (emailChanged || before !== (await readAccessSnapshot(body.email))) {
      await bumpSessionVersions(emails);
    }
    return NextResponse.json({ ...result, boardVersions });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Fill email, Jira name, title, and squad." }, { status: 400 });
    }
    if (error instanceof AccessPersonError) {
      return NextResponse.json(
        { error: error.message, candidates: error.candidates ?? [] },
        { status: error.status },
      );
    }
    const message = publicErrorMessage(error, "Could not save this person.");
    const status = typeof (error as { status?: number }).status === "number" ? (error as { status: number }).status : 503;
    return NextResponse.json({ error: message }, { status });
  }
}

/** Super admin removes an Access person (soft delete: kept under Removed, can be restored). */
async function handleDELETE(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access || access.role !== "super_admin") return forbidden();
  try {
    const body = deletePersonSchema.parse(await readJsonBody(request));
    await assertActiveSuperAdminRemains([body.email], false);
    await softDeleteAccessUser(body.email);
    invalidateSquadPeopleCache();
    await bumpSessionVersions([body.email]);
    return NextResponse.json({ email: body.email, deleted: true });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Pick a person to remove." }, { status: 400 });
    }
    if (error instanceof PublicError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const missing = typeof error === "object" && error !== null && (error as { code?: string }).code === "P2025";
    if (missing) {
      return NextResponse.json({ error: "That user is not in Access." }, { status: 404 });
    }
    const message = publicErrorMessage(error, "Could not remove this person.");
    return NextResponse.json({ error: message }, { status: 503 });
  }
}

export const POST = withRoute("api.user-management.person.post", "Something went wrong. Please try again.", handlePOST);
export const DELETE = withRoute("api.user-management.person.delete", "Something went wrong. Please try again.", handleDELETE);
