/**
 * POST /api/auth/pre-sign-in: checks a Jira email and API token before sign-in and returns the squads
 * the person may pick. Open to anyone with an email on the allowed domain; rate limited per IP and per email.
 */
import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { isSignInAllowedEmail } from "@/constants/signIn";
import { getAllowedEmailDomain } from "@/lib/config/appConfig";
import { readAccessRegistry } from "@/lib/access/registry";
import { clearExpiredJiraApiTokens, upsertJiraAccount } from "@/lib/authz/jiraAccountsStore";
import { sanitizeSquadKey } from "@/lib/authz/permissions";
import { resolveEntitlements } from "@/lib/authz/resolveEntitlements";
import { signInSquadsForMemberships } from "@/lib/authz/sessionScope";
import { clientIpFromRequest, consumeSharedRateLimit } from "@/lib/security/rateLimit";
import { withRoute, toErrorResponse } from "@/lib/http/apiError";
import { getTracker } from "@/lib/tracker";

async function handlePOST(request: Request) {
  const ip = clientIpFromRequest(request);
  const limited = await consumeSharedRateLimit(`pre-sign-in:${ip}`, 20, 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { error: "Too many sign-in attempts. Try again later.", code: "RATE_LIMITED" },
      {
        status: 429,
        headers: { "Retry-After": String(limited.retryAfterSec) },
      },
    );
  }

  let body: { email?: string; apiKey?: string };
  try {
    body = (await readJsonBody(request)) as { email?: string; apiKey?: string };
  } catch (error) {
    return unreadableBodyResponse(error);
  }

  const email = String(body.email ?? "")
    .trim()
    .toLowerCase();
  const apiKey = String(body.apiKey ?? "").trim();
  if (!email || !apiKey || !isSignInAllowedEmail(email, await getAllowedEmailDomain())) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  const perEmail = await consumeSharedRateLimit(`pre-sign-in-email:${email}`, 10, 60_000);
  if (!perEmail.ok) {
    return NextResponse.json(
      { error: "Too many sign-in attempts. Try again later.", code: "RATE_LIMITED" },
      {
        status: 429,
        headers: { "Retry-After": String(perEmail.retryAfterSec) },
      },
    );
  }

  const tracker = getTracker();
  const jiraProfile = await tracker.verifySignIn(email, apiKey);
  if (!jiraProfile) {
    return NextResponse.json({ error: `Invalid ${tracker.name} email or API key` }, { status: 401 });
  }

  let registry;
  let ent;
  try {
    registry = await readAccessRegistry();
    ent = await resolveEntitlements(email);
  } catch (error) {
    return toErrorResponse(error, "Access registry unavailable", "api.auth.pre-sign-in.post");
  }

  const nameById = Object.fromEntries(registry.squads.map((s) => [sanitizeSquadKey(s.id), s.name]));
  const account = registry.users.find((user) => user.email === email);
  if (account?.plannerAccess === false) {
    return NextResponse.json({ error: "This account does not have Sprint Planner access." }, { status: 403 });
  }

  if (ent.globalAdmin) {
    await upsertJiraAccount(email, jiraProfile.accountId, apiKey);
    const squads = registry.squads
      .filter((s) => !s.hidden)
      .map((s) => {
        const id = sanitizeSquadKey(s.id);
        return id ? { id, name: s.name } : null;
      })
      .filter((s): s is { id: string; name: string } => s != null);
    return NextResponse.json({
      mode: "super_admin" as const,
      needsSquadPicker: squads.length > 1,
      displayName: jiraProfile.displayName,
      accountId: jiraProfile.accountId,
      squads,
    });
  }

  const knownIds = new Set(
    registry.squads.map((s) => sanitizeSquadKey(s.id)).filter((id): id is string => id != null),
  );
  const memberships = ent.memberships
    .map((m) => {
      const id = sanitizeSquadKey(m.squadId);
      if (!id || !knownIds.has(id)) return null;
      return { squadId: id, role: m.role, name: nameById[id] ?? m.name ?? id };
    })
    .filter((m): m is { squadId: string; role: "em" | "editor" | "reviewer"; name: string } => m != null);
  // Same rule as sign-in: editors with no EM role only pick among squads where they edit.
  const squads = signInSquadsForMemberships(memberships).map((m) => ({
    id: m.squadId,
    name: m.name,
    role: m.role,
  }));

  if (squads.length === 0) {
    return NextResponse.json({ error: "No squad access for this account" }, { status: 403 });
  }

  await upsertJiraAccount(email, jiraProfile.accountId, apiKey);
  // Housekeeping: drop other people's Jira tokens that have not been used for the token lifetime.
  await clearExpiredJiraApiTokens().catch(() => 0);
  return NextResponse.json({
    mode: "member" as const,
    needsSquadPicker: squads.length > 1,
    displayName: jiraProfile.displayName,
    accountId: jiraProfile.accountId,
    squads,
  });
}

export const POST = withRoute("api.auth.pre-sign-in.post", "Something went wrong. Please try again.", handlePOST);
