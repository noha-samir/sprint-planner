/** GET /api/squads: squads the signed-in user can open. Super admins get every squad that is not hidden. */
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { readAccessRegistry } from "@/lib/access/registry";
import { getSessionAccess, isSuperAdminAccess, unauthenticated } from "@/lib/access/server";
import { sanitizeSquadKey } from "@/lib/authz/permissions";
import { withRoute } from "@/lib/http/apiError";

async function handleGET() {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access) return unauthenticated();
  const registry = await readAccessRegistry();
  const squads = registry.squads.filter((s) => {
    const id = sanitizeSquadKey(s.id);
    if (!id) return false;
    if (isSuperAdminAccess(access)) {
      return !s.hidden;
    }
    return access.allowedSquads.includes(id);
  });
  return NextResponse.json({
    squads: squads.map((s) => ({ id: s.id, name: s.name, icon: s.icon ?? null })),
  });
}

export const GET = withRoute("api.squads.get", "Something went wrong. Please try again.", handleGET);
