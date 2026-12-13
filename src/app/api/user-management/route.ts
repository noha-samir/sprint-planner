import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { publicErrorMessage } from "@/lib/http/publicErrorResponse";
import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { auth } from "@/auth";
import { forbidden, getSessionAccess } from "@/lib/access/server";
import { PublicError } from "@/lib/http/publicError";
import {
  assertActiveSuperAdminRemains,
  isActiveSuperAdmin,
  readAccessRegistry,
  setUserPlannerAccess,
  writeAccessRegistry,
  type AccessRegistry,
} from "@/lib/access/registry";
import { parseUserManagementWriteBody } from "@/lib/access/registryValidation";
import {
  bumpSessionVersions,
  emailsNeedingSessionRevoke,
} from "@/lib/authz/sessionRevocation";
import { provisionMissingSquadJiraConfigs } from "@/lib/integrations/jira/provisionSquadJira";
import { sanitizeSquadKey } from "@/lib/authz/permissions";
import {
  allowedSquadIdsForUserManagement,
  scopeAccessRegistry,
} from "@/lib/access/userManagementScope";
import { jiraRosterByEmail } from "@/lib/access/syncAccessJiraName";
import { personIsTracked } from "@/lib/planner/personPlacement";
import { assertPlannerAccessMatchesJira, PlannerAccessCheckError } from "@/lib/access/verifyPlannerAccess";
import { withRoute } from "@/lib/http/apiError";

const plannerAccessSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
  plannerAccess: z.boolean(),
});

/** True when at least one person can still sign in and manage Access. */
const hasSuperAdmin = (registry: AccessRegistry) => registry.users.some(isActiveSuperAdmin);

async function handleGET() {
  const session = await auth();
  const access = getSessionAccess(session);
  if (
    !access ||
    (access.role !== "super_admin" &&
      access.role !== "em" &&
      access.role !== "editor" &&
      access.role !== "reviewer")
  ) {
    return forbidden();
  }
  try {
    const registry = await readAccessRegistry();
    const allowedSquadIds = allowedSquadIdsForUserManagement(access);
    const scoped = scopeAccessRegistry(registry, allowedSquadIds);
    const links = await jiraRosterByEmail(scoped.users.map((user) => user.email));
    return NextResponse.json({
      ...scoped,
      users: scoped.users.map((user) => {
        const email = user.email.trim().toLowerCase();
        const link = links.get(email);
        return {
          ...user,
          jiraLinked: Boolean(link),
          jiraName: user.jiraDisplayName ?? link?.name ?? null,
          homeSquadId: link?.homeSquadId ?? user.squadId ?? null,
          jiraSynced: Boolean(user.jiraSyncedAt),
          jiraSyncError: user.jiraSyncError ?? null,
          tracked: personIsTracked(user.title, user.squadId),
          removed: Boolean(user.deletedAt),
        };
      }),
    });
  } catch (error) {
    const message = publicErrorMessage(error, "Failed to load access registry");
    return NextResponse.json({ error: message }, { status: 503 });
  }
}

/** Turn Sprint Planner sign-in on or off. Does not call Jira and does not change the sync flag. */
async function handlePATCH(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access || access.role !== "super_admin") return forbidden();
  try {
    const body = plannerAccessSchema.parse(await readJsonBody(request));
    await assertActiveSuperAdminRemains([body.email], body.plannerAccess);
    await setUserPlannerAccess(body.email, body.plannerAccess);
    await bumpSessionVersions([body.email]);
    return NextResponse.json({ email: body.email, plannerAccess: body.plannerAccess });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Enter an email and an access choice." }, { status: 400 });
    }
    if (error instanceof PublicError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const missing = typeof error === "object" && error !== null && (error as { code?: string }).code === "P2025";
    if (missing) {
      return NextResponse.json({ error: "That user is not in Access." }, { status: 404 });
    }
    const message = publicErrorMessage(error, "Could not update Sprint Planner access.");
    return NextResponse.json({ error: message }, { status: 503 });
  }
}

async function handlePUT(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access || access.role !== "super_admin") return forbidden();

  let previous: AccessRegistry;
  try {
    previous = await readAccessRegistry();
  } catch (error) {
    const message = publicErrorMessage(error, "Failed to load access registry");
    return NextResponse.json({ error: message }, { status: 503 });
  }

  let parsed: ReturnType<typeof parseUserManagementWriteBody>;
  try {
    parsed = parseUserManagementWriteBody(await readJsonBody(request));
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Invalid access registry payload.", details: error.flatten() },
        { status: 400 },
      );
    }
    return unreadableBodyResponse(error);
  }

  const body: AccessRegistry = {
    squads: parsed.squads,
    users: parsed.users,
    squadAccounts: parsed.squadAccounts,
  };

  if (!hasSuperAdmin(body)) {
    return NextResponse.json(
      { error: "At least one Super Admin must remain." },
      { status: 400 },
    );
  }

  const previousIds = new Set(previous.squads.map((s) => sanitizeSquadKey(s.id)).filter(Boolean));
  const nextIds = new Set(body.squads.map((s) => sanitizeSquadKey(s.id)).filter(Boolean));
  const removed = [...previousIds].filter((id) => id && !nextIds.has(id));
  if (removed.length > 0) {
    return NextResponse.json(
      {
        error:
          "Removing squads via PUT is not allowed (cascades delete planner data). Hide the squad or use DELETE.",
        removedSquadIds: removed,
      },
      { status: 400 },
    );
  }

  try {
    await assertPlannerAccessMatchesJira(
      previous.users,
      body.users,
      body.squads.map((squad) => squad.id),
    );
  } catch (error) {
    if (error instanceof PlannerAccessCheckError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const detail = publicErrorMessage(error, "Jira check failed");
    return NextResponse.json({ error: detail }, { status: 503 });
  }

  try {
    await writeAccessRegistry(body);
  } catch (error) {
    const detail = publicErrorMessage(error, "Save failed");
    return NextResponse.json({ error: `Could not save access. ${detail}` }, { status: 503 });
  }
  const next = await readAccessRegistry();

  const revoked = emailsNeedingSessionRevoke(previous, next);
  if (revoked.length > 0) {
    await bumpSessionVersions(revoked);
  }

  let jiraMessages: string[] = [];
  try {
    jiraMessages = await provisionMissingSquadJiraConfigs(
      next.squads.map((squad) => ({ id: squad.id, name: squad.name, pmEmails: squad.pmEmails })),
      access.email,
    );
  } catch {
    jiraMessages = ["Jira fields could not be filled. Set them under People & Jira."];
  }

  return NextResponse.json({ ok: true, revokedSessions: revoked.length, jiraMessages });
}

export const GET = withRoute("api.user-management.get", "Something went wrong. Please try again.", handleGET);
export const PATCH = withRoute("api.user-management.patch", "Something went wrong. Please try again.", handlePATCH);
export const PUT = withRoute("api.user-management.put", "Something went wrong. Please try again.", handlePUT);
