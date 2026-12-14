import { beforeEach, describe, expect, it, vi } from "vitest";
import { expectApiError, internalError, isolateRouteTest, revokedSession, sessionFor, setSession } from "@/test/routeTestUtils";
import { clearJiraApiToken } from "@/lib/authz/jiraAccountsStore";
import { POST } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/authz/jiraAccountsStore", () => ({ clearJiraApiToken: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
});

describe("POST /api/auth/clear-jira-token", () => {
  it("answers 401 with no session", async () => {
    setSession(null);
    const body = await expectApiError(await POST(), 401, "UNAUTHENTICATED");
    expect(body.error).toBe("Unauthorized");
    expect(clearJiraApiToken).not.toHaveBeenCalled();
  });

  it.each(["reviewer", "editor", "em", "super_admin"] as const)("clears the %s's own token only", async (role) => {
    setSession(sessionFor(role, { email: " Person@Example.com " }));
    const res = await POST();
    expect(await res.json()).toEqual({ ok: true });
    expect(clearJiraApiToken).toHaveBeenCalledWith("person@example.com");
  });

  it("still clears the token for a revoked session (sign-out after revocation)", async () => {
    // Current behaviour: the route reads only the session email, not the revoked flag. Clearing
    // your own token is harmless, so this is intended to let sign-out finish.
    setSession(revokedSession("editor"));
    const res = await POST();
    expect(res.status).toBe(200);
    expect(clearJiraApiToken).toHaveBeenCalledWith("editor@example.com");
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    vi.mocked(clearJiraApiToken).mockRejectedValue(internalError());
    const body = await expectApiError(await POST(), 500, "INTERNAL");
    expect(body.error).toBe("Failed to clear Jira token");
    expect(JSON.stringify(body)).not.toContain("hunter2");
  });
});
