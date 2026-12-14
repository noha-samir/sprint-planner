import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  internalError,
  isolateRouteTest,
  oversizedRequest,
  rolesExcept,
  sessionFor,
  setSession,
  testRegistry,
} from "@/test/routeTestUtils";
import {
  assertActiveSuperAdminRemains,
  readAccessRegistry,
  setUserPlannerAccess,
  writeAccessRegistry,
  type AccessRegistry,
} from "@/lib/access/registry";
import { accessRegistryVersion } from "@/lib/access/registryVersion";
import { assertPlannerAccessMatchesJira, PlannerAccessCheckError } from "@/lib/access/verifyPlannerAccess";
import { bumpSessionVersions } from "@/lib/authz/sessionRevocation";
import { PublicError } from "@/lib/http/publicError";
import { provisionMissingSquadJiraConfigs } from "@/lib/tracker";
import { GET, PATCH, PUT } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
  writeAccessRegistry: vi.fn(),
  setUserPlannerAccess: vi.fn(),
  assertActiveSuperAdminRemains: vi.fn(),
}));
vi.mock("@/lib/authz/sessionRevocation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/authz/sessionRevocation")>()),
  bumpSessionVersions: vi.fn(),
}));
vi.mock("@/lib/access/syncAccessJiraName", () => ({ jiraRosterByEmail: vi.fn(async () => new Map()) }));
vi.mock("@/lib/access/verifyPlannerAccess", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/verifyPlannerAccess")>()),
  assertPlannerAccessMatchesJira: vi.fn(),
}));
vi.mock("@/lib/tracker", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tracker")>()),
  provisionMissingSquadJiraConfigs: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(writeAccessRegistry).mockResolvedValue(undefined);
  vi.mocked(assertPlannerAccessMatchesJira).mockResolvedValue(undefined as never);
  vi.mocked(provisionMissingSquadJiraConfigs).mockResolvedValue([]);
});

describe("GET /api/access", () => {
  it("refuses a caller with no session", async () => {
    setSession(null);
    await expectApiError(await GET(), 401, "UNAUTHENTICATED");
  });

  it.each(["reviewer", "editor", "em"] as const)("shows a %s only their own squad", async (role) => {
    setSession(sessionFor(role));
    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { squads: Array<{ id: string }>; registryVersion: string };
    expect(body.squads.map((s) => s.id)).toEqual(["north"]);
    expect(body.registryVersion).toBe(accessRegistryVersion(testRegistry()));
  });

  it("shows a super admin every squad with Jira link fields on each user", async () => {
    setSession(sessionFor("super_admin"));
    const res = await GET();
    const body = (await res.json()) as { squads: Array<{ id: string }>; users: Array<Record<string, unknown>> };
    expect(body.squads.map((s) => s.id)).toEqual(["north", "south", "east"]);
    expect(body.users[0]).toMatchObject({ email: "super-admin@example.com", jiraLinked: false, removed: false });
    expect(readAccessRegistry).toHaveBeenCalledWith({ fresh: true });
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(readAccessRegistry).mockRejectedValue(internalError());
    await expectNoLeak(await GET(), "Failed to load access registry");
  });
});

describe("PATCH /api/access", () => {
  const patch = (body: unknown) => PATCH(apiRequest("/api/access", { method: "PATCH", body }));

  it("refuses a caller with no session", async () => {
    setSession(null);
    await expectApiError(await patch({ email: "editor@example.com", plannerAccess: false }), 401, "UNAUTHENTICATED");
  });

  it.each(rolesExcept("super_admin"))("refuses a %s", async (role) => {
    setSession(sessionFor(role));
    await expectApiError(await patch({ email: "editor@example.com", plannerAccess: false }), 403, "FORBIDDEN");
    expect(setUserPlannerAccess).not.toHaveBeenCalled();
  });

  it("turns sign-in off and revokes that person's sessions", async () => {
    setSession(sessionFor("super_admin"));
    const res = await patch({ email: " Editor@Example.com ", plannerAccess: false });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ email: "editor@example.com", plannerAccess: false });
    expect(assertActiveSuperAdminRemains).toHaveBeenCalledWith(["editor@example.com"], false);
    expect(setUserPlannerAccess).toHaveBeenCalledWith("editor@example.com", false);
    expect(bumpSessionVersions).toHaveBeenCalledWith(["editor@example.com"]);
  });

  it("answers 400 for a bad body", async () => {
    setSession(sessionFor("super_admin"));
    const body = await expectApiError(await patch({ email: "not-an-email", plannerAccess: "yes" }), 400, "BAD_REQUEST");
    expect(body.error).toBe("Enter an email and an access choice.");
  });

  it("refuses to turn off the last active super admin", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(assertActiveSuperAdminRemains).mockRejectedValue(
      new PublicError("At least one active Super Admin must remain.", 400),
    );
    const body = await expectApiError(
      await patch({ email: "super-admin@example.com", plannerAccess: false }),
      400,
      "BAD_REQUEST",
    );
    expect(body.error).toBe("At least one active Super Admin must remain.");
    expect(setUserPlannerAccess).not.toHaveBeenCalled();
  });

  it("answers 404 for someone who is not in Access", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(setUserPlannerAccess).mockRejectedValue(Object.assign(new Error("Record to update not found."), { code: "P2025" }));
    const body = await expectApiError(await patch({ email: "nobody@example.com", plannerAccess: true }), 404, "NOT_FOUND");
    expect(body.error).toBe("That user is not in Access.");
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(setUserPlannerAccess).mockRejectedValue(internalError());
    await expectNoLeak(await patch({ email: "editor@example.com", plannerAccess: true }), "Could not update Sprint Planner access.");
  });
});

describe("PUT /api/access", () => {
  const put = (body: unknown) => PUT(apiRequest("/api/access", { method: "PUT", body }));
  const validBody = (registry: AccessRegistry = testRegistry()) => ({
    ...registry,
    baseVersion: accessRegistryVersion(testRegistry()),
  });

  it("refuses a caller with no session", async () => {
    setSession(null);
    await expectApiError(await put(validBody()), 401, "UNAUTHENTICATED");
  });

  it.each(rolesExcept("super_admin"))("refuses a %s", async (role) => {
    setSession(sessionFor(role));
    await expectApiError(await put(validBody()), 403, "FORBIDDEN");
    expect(writeAccessRegistry).not.toHaveBeenCalled();
  });

  it("saves the registry, revokes changed sessions and fills missing Jira fields", async () => {
    setSession(sessionFor("super_admin"));
    const next = testRegistry();
    next.users[2] = { ...next.users[2], role: "em" };
    vi.mocked(readAccessRegistry).mockResolvedValueOnce(testRegistry()).mockResolvedValueOnce(next);
    vi.mocked(provisionMissingSquadJiraConfigs).mockResolvedValue(["South: Jira fields filled."]);
    const res = await put(validBody());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, revokedSessions: 1, jiraMessages: ["South: Jira fields filled."] });
    const saved = vi.mocked(writeAccessRegistry).mock.calls[0][0];
    expect(saved).not.toHaveProperty("baseVersion");
    expect(saved.squads.map((s) => s.id)).toEqual(["north", "south", "east"]);
    expect(bumpSessionVersions).toHaveBeenCalledWith(["editor@example.com"]);
    expect(provisionMissingSquadJiraConfigs).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ id: "north", name: "North" })]),
      "super-admin@example.com",
    );
  });

  it("still saves when filling Jira fields fails, with a safe message", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(provisionMissingSquadJiraConfigs).mockRejectedValue(internalError());
    const res = await put(validBody());
    const body = (await res.json()) as { jiraMessages: string[] };
    expect(res.status).toBe(200);
    expect(body.jiraMessages).toEqual(["Jira fields could not be filled. Set them under People & Jira."]);
  });

  it("answers 400 VALIDATION for a bad registry", async () => {
    setSession(sessionFor("super_admin"));
    const body = await expectApiError(await put({ squads: [], users: [], squadAccounts: [] }), 400, "VALIDATION");
    expect(body.error).toBe("Invalid access registry payload.");
    expect(body.fields).toEqual(["squads"]);
  });

  it("answers 413 for a body over the 256 KB limit", async () => {
    setSession(sessionFor("super_admin"));
    await expectApiError(await PUT(oversizedRequest("/api/access", "PUT", 256 * 1024 + 1)), 413, "PAYLOAD_TOO_LARGE");
  });

  it("answers 409 when Access changed since the page loaded", async () => {
    setSession(sessionFor("super_admin"));
    await expectApiError(await put({ ...testRegistry(), baseVersion: "older-version" }), 409, "CONFLICT");
    expect(writeAccessRegistry).not.toHaveBeenCalled();
  });

  it.each([
    ["no super admin at all", (r: AccessRegistry) => ({ ...r, users: r.users.filter((u) => u.role !== "super_admin") })],
    ["the only super admin with sign-in off", (r: AccessRegistry) => ({ ...r, users: r.users.map((u) => (u.role === "super_admin" ? { ...u, plannerAccess: false } : u)) })],
    ["the only super admin removed", (r: AccessRegistry) => ({ ...r, users: r.users.map((u) => (u.role === "super_admin" ? { ...u, deletedAt: "2026-12-01T00:00:00.000Z" } : u)) })],
  ])("refuses %s: at least one Super Admin must remain", async (_label, change) => {
    setSession(sessionFor("super_admin"));
    const body = await expectApiError(await put(validBody(change(testRegistry()))), 400, "BAD_REQUEST");
    expect(body.error).toBe("At least one Super Admin must remain.");
    expect(writeAccessRegistry).not.toHaveBeenCalled();
  });

  it("refuses to remove a squad through PUT", async () => {
    setSession(sessionFor("super_admin"));
    const registry = testRegistry();
    registry.squads = registry.squads.filter((s) => s.id !== "east");
    const body = await expectApiError(await put(validBody(registry)), 400, "BAD_REQUEST");
    expect(body.removedSquadIds).toEqual(["east"]);
    expect(writeAccessRegistry).not.toHaveBeenCalled();
  });

  it("passes on the Jira check's own message", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(assertPlannerAccessMatchesJira).mockRejectedValue(
      new PlannerAccessCheckError("editor@example.com is not linked to a Jira account, so Sprint Planner access cannot be turned on."),
    );
    const body = await expectApiError(await put(validBody()), 400);
    expect(body.error).toContain("is not linked to a Jira account");
    expect(writeAccessRegistry).not.toHaveBeenCalled();
  });

  it("hides internal error text from the Jira check", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(assertPlannerAccessMatchesJira).mockRejectedValue(internalError());
    await expectNoLeak(await put(validBody()), "Jira check failed");
  });

  it("prefixes a safe save error, and hides an unexpected one", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(writeAccessRegistry).mockRejectedValueOnce(new PublicError("Squad north has no EM.", 400));
    const body = await expectApiError(await put(validBody()), 400);
    expect(body.error).toBe("Could not save access. Squad north has no EM.");

    vi.mocked(writeAccessRegistry).mockRejectedValueOnce(internalError());
    await expectNoLeak(await put(validBody()), "Could not save access.");
  });
});
