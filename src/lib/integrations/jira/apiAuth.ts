import { ensureStoryStatusCatalog } from "@/lib/settings/boardSettingsStore";
import type { SessionAccess } from "@/lib/access/server";
import { canReadFromSession, canWriteFromSession, forbidden, getSessionAccess, resolveRequestedSquadId, getSquadIdFromRequest, unauthenticated } from "@/lib/access/server";
import { NextResponse } from "next/server";

type SquadAuthSuccess = { access: SessionAccess; squadId: string };
type SquadAuthError = { error: NextResponse };


/** Re-exported for older imports; the helper lives in `@/lib/access/server`. */
export { getSquadIdFromRequest };

const requireSessionAccess = async (
  request: Request,
): Promise<{ access: SessionAccess; squadId: string | null } | SquadAuthError> => {
  const { auth } = await import("@/auth");
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access) {
    return { error: unauthenticated() };
  }
  const squadId = await resolveRequestedSquadId(access, getSquadIdFromRequest(request));
  // Jira work maps statuses through the saved status list (board settings).
  await ensureStoryStatusCatalog();
  return { access, squadId };
};

/** Check that the signed-in user can edit the requested squad; returns the access and squad id, or a 403 response. */
export const requireWriteAccess = async (request: Request): Promise<SquadAuthSuccess | SquadAuthError> => {
  const result = await requireSessionAccess(request);
  if ("error" in result) {
    return result;
  }
  const squadId = result.squadId;
  if (!squadId || !canWriteFromSession(result.access, squadId)) {
    return { error: forbidden() };
  }
  return { access: result.access, squadId };
};

/** Super admin only — Jira product configuration and account sync. */
export const requireSuperAdminAccess = async (
  request: Request,
): Promise<SquadAuthSuccess | SquadAuthError> => {
  const result = await requireSessionAccess(request);
  if ("error" in result) {
    return result;
  }
  if (result.access.role !== "super_admin" && !result.access.globalAdmin) {
    return { error: forbidden() };
  }
  const squadId = result.squadId;
  if (!squadId) {
    return { error: forbidden() };
  }
  return { access: result.access, squadId };
};

/** Check that the signed-in user can view the requested squad; returns the access and squad id, or a 403 response. */
export const requireReadAccess = async (request: Request): Promise<SquadAuthSuccess | SquadAuthError> => {
  const result = await requireSessionAccess(request);
  if ("error" in result) {
    return result;
  }
  const squadId = result.squadId;
  if (!squadId || !canReadFromSession(result.access, squadId)) {
    return { error: forbidden() };
  }
  return { access: result.access, squadId };
};
