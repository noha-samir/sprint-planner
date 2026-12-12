import { readJsonBody } from "@/lib/http/readJsonBody";
import { publicErrorMessage } from "@/lib/http/publicErrorResponse";
import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { auth } from "@/auth";
import { AccessPersonError, createOrUpdateAccessPerson } from "@/lib/access/createAccessPerson";
import { PERSON_TITLES } from "@/lib/access/personTitle";
import { hardDeleteAccessUser, softDeleteAccessUser } from "@/lib/access/registry";
import { forbidden, getSessionAccess } from "@/lib/access/server";
import { invalidateSquadPeopleCache } from "@/lib/planner/squadPeopleClient";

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

const deletePersonSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(320),
    softDelete: z.literal(true).optional(),
    permanent: z.literal(true).optional(),
  })
  .refine((body) => body.softDelete === true || body.permanent === true, {
    message: "Choose soft delete or permanent delete.",
  });

/** Super admin adds or updates a person in Access Control (Jira name verified). */
export async function POST(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access || access.role !== "super_admin") return forbidden();
  try {
    const body = personSchema.parse(await readJsonBody(request));
    const result = await createOrUpdateAccessPerson(body);
    invalidateSquadPeopleCache();
    return NextResponse.json(result);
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

/** Super admin soft-deletes or permanently deletes an Access person. */
export async function DELETE(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access || access.role !== "super_admin") return forbidden();
  try {
    const body = deletePersonSchema.parse(await readJsonBody(request));
    if (body.permanent) {
      await hardDeleteAccessUser(body.email);
    } else {
      await softDeleteAccessUser(body.email);
    }
    invalidateSquadPeopleCache();
    return NextResponse.json({ email: body.email, deleted: true, permanent: Boolean(body.permanent) });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Pick a person to remove." }, { status: 400 });
    }
    const missing = typeof error === "object" && error !== null && (error as { code?: string }).code === "P2025";
    if (missing) {
      return NextResponse.json({ error: "That user is not in Access." }, { status: 404 });
    }
    const message = publicErrorMessage(error, "Could not remove this person.");
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
