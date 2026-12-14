import type { Session } from "next-auth";
import { apiError } from "@/lib/http/apiError";
import { PublicError } from "@/lib/http/publicError";
import { readAccessRegistry } from "@/lib/access/registry";
import { canReadSquad, canWriteSquad, sanitizeSquadKey } from "@/lib/authz/permissions";
import type { SquadMembershipRole } from "@/lib/authz/types";
import { normalizeUserRole, type UserRole } from "./control";

export interface SessionAccess {
  email: string;
  role: UserRole;
  squadId: string | null;
  globalAdmin: boolean;
  allowedSquads: string[];
  squadRoles: Record<string, SquadMembershipRole>;
  /** Signed-in user's Jira account id (verified with Jira at sign-in), when known. */
  jiraAccountId?: string | null;
}

/**
 * The squad a request asks for: the `x-squad-id` header, else the `squadId` query parameter.
 * Not trusted on its own: pass it to `resolveRequestedSquadId` / the role checks.
 * @param request - Incoming request.
 */
export const getSquadIdFromRequest = (request: Request): string | null =>
  request.headers.get("x-squad-id") ?? new URL(request.url).searchParams.get("squadId");

/**
 * Whether the caller is a super admin (role or global admin flag).
 * @param access - Session access (or anything with role and globalAdmin).
 */
export const isSuperAdminAccess = (access: { role: string; globalAdmin?: boolean } | null | undefined): boolean =>
  Boolean(access && (access.globalAdmin || access.role === "super_admin"));

/** Standard 403 response for a signed-in caller who may not do this. */
export const forbidden = () => apiError(403, "Forbidden");

/** Standard 401 response when there is no usable session (signed out, or the session was revoked). */
export const unauthenticated = () => apiError(401, "Sign in again to continue.");

function coerceSquadRoles(value: unknown): Record<string, SquadMembershipRole> {
  if (!value || typeof value !== "object") return {};
  const out: Record<string, SquadMembershipRole> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const id = sanitizeSquadKey(k);
    if (!id) continue;
    if (v === "em" || v === "editor" || v === "reviewer") out[id] = v;
  }
  return out;
}

/**
 * Derive server-side access from the NextAuth session.
 * Returns null when the session is missing or revoked.
 * Members (not super admins) are limited to the squad they signed into.
 */
export const getSessionAccess = (session: Session | null): SessionAccess | null => {
  if (session?.error === "SessionRevoked") {
    return null;
  }
  const email = session?.user?.email?.toLowerCase();
  const role = normalizeUserRole(session?.user?.role);
  if (!email || !role) {
    return null;
  }
  const globalAdmin = role === "super_admin" || Boolean(session?.user?.globalAdmin);
  const rawAllowed = session?.user?.allowedSquads;
  let allowedSquads = Array.isArray(rawAllowed)
    ? (rawAllowed.map((s) => sanitizeSquadKey(String(s))).filter(Boolean) as string[])
    : [];
  const primarySquad = sanitizeSquadKey(session?.user?.squadId ?? null);
  if (allowedSquads.length === 0 && primarySquad) {
    allowedSquads = [primarySquad];
  }
  let squadRoles = coerceSquadRoles(session?.user?.squadRoles);
  if (Object.keys(squadRoles).length === 0 && primarySquad) {
    squadRoles =
      role === "em"
        ? { [primarySquad]: "em" }
        : role === "editor"
          ? { [primarySquad]: "editor" }
          : role === "reviewer"
            ? { [primarySquad]: "reviewer" }
            : squadRoles;
  }

  // Members are locked to the squad they signed into, with the role the session holds there.
  // A role held on another squad never applies here. Super admins still switch among all squads.
  if (!globalAdmin) {
    allowedSquads = primarySquad ? [primarySquad] : [];
    squadRoles = primarySquad ? { [primarySquad]: role as SquadMembershipRole } : {};
  }

  return {
    email,
    role,
    squadId: primarySquad,
    globalAdmin,
    allowedSquads,
    squadRoles,
    jiraAccountId: session?.user?.jiraAccountId?.trim() || null,
  };
};

/**
 * Resolve which squad id an API call should use: the requested squad, else the session's squad,
 * else the first allowed one.
 * A request that names a squad the session may not use is refused (403), never redirected to
 * another squad: a stale tab must not write one squad's data into another.
 * @throws PublicError 403 when the requested squad is unknown or outside the session.
 */
const SQUAD_NOT_AVAILABLE = "You are not signed in to this squad. Reload the page, or sign in to that squad.";

export async function resolveRequestedSquadId(
  access: SessionAccess,
  squadIdFromRequest: string | null | undefined,
): Promise<string | null> {
  const requested = sanitizeSquadKey(squadIdFromRequest ?? null);
  const fallback = sanitizeSquadKey(access.squadId);
  if (isSuperAdminAccess(access)) {
    const registry = await readAccessRegistry();
    const known = new Set(registry.squads.map((s) => sanitizeSquadKey(s.id)).filter(Boolean) as string[]);
    if (requested) {
      if (known.has(requested)) return requested;
      throw new PublicError(SQUAD_NOT_AVAILABLE, 403);
    }
    if (fallback && known.has(fallback)) return fallback;
    const first =
      registry.squads.find((s) => !s.hidden)?.id ?? registry.squads[0]?.id ?? null;
    return sanitizeSquadKey(first);
  }
  if (requested) {
    if (access.allowedSquads.includes(requested)) return requested;
    throw new PublicError(SQUAD_NOT_AVAILABLE, 403);
  }
  if (fallback && access.allowedSquads.includes(fallback)) return fallback;
  const firstAllowed = access.allowedSquads[0] ?? null;
  return sanitizeSquadKey(firstAllowed);
}

/** Whether the session may read planner data for the squad. */
export const canReadFromSession = (access: SessionAccess | null, squadId: string | null): boolean => {
  if (!access) return false;
  return canReadSquad({
    globalAdmin: isSuperAdminAccess(access),
    allowedSquads: access.allowedSquads,
    squadId,
  });
};

/** Sprint lifecycle on the squad (new sprint, mark progress, buffer, restore): super admin or that squad's EM. */
export const canManageSprintFromSession = (
  access: SessionAccess | null,
  squadId: string | null,
): boolean => {
  if (!access || !squadId) return false;
  if (isSuperAdminAccess(access)) return true;
  return access.squadRoles[squadId] === "em" && canWriteFromSession(access, squadId);
};

/** Whether the session may mutate planner/Jira write APIs for the squad. */
export const canWriteFromSession = (access: SessionAccess | null, squadId: string | null): boolean => {
  if (!access) return false;
  return canWriteSquad({
    globalAdmin: isSuperAdminAccess(access),
    squadRoles: access.squadRoles,
    squadId,
  });
};
