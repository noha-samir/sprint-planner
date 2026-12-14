import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  GENERIC_ROUTE_MESSAGE,
  HOME_SQUAD,
  internalError,
  isolateRouteTest,
  OTHER_SQUAD,
  rolesExcept,
  sessionFor,
  setSession,
  testRegistry,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { readSquadJiraConfig, writeSquadJiraConfig } from "@/lib/tracker";
import { defaultSquadJiraConfig } from "@/lib/tracker/shared";
import { GET, PUT } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/tracker", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tracker")>()),
  readSquadJiraConfig: vi.fn(),
  writeSquadJiraConfig: vi.fn(),
}));

const current = {
  ...defaultSquadJiraConfig(),
  siteUrl: "https://north-example.atlassian.net",
  projectKey: "NOR",
  assigneeMap: { "acc-1": "Dev One" },
  assigneesSyncedAt: "2026-12-01T00:00:00.000Z",
};

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(readSquadJiraConfig).mockResolvedValue(current);
});

describe("GET /api/tracker/config", () => {
  it.each([null, ...rolesExcept("super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await GET(apiRequest("/api/tracker/config")), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(readSquadJiraConfig).not.toHaveBeenCalled();
  });

  it("returns the requested squad's settings to a super admin", async () => {
    setSession(sessionFor("super_admin"));
    const res = await GET(apiRequest("/api/tracker/config", { squadId: OTHER_SQUAD }));
    expect(await res.json()).toEqual(current);
    expect(readSquadJiraConfig).toHaveBeenCalledWith(OTHER_SQUAD);
  });

  it("hides internal error text behind the generic message", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(readSquadJiraConfig).mockRejectedValue(internalError());
    await expectNoLeak(await GET(apiRequest("/api/tracker/config")), GENERIC_ROUTE_MESSAGE);
  });
});

describe("PUT /api/tracker/config", () => {
  const put = (body: unknown) => PUT(apiRequest("/api/tracker/config", { method: "PUT", body }));

  it.each([null, ...rolesExcept("super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await put({ projectKey: "SOU" }), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(writeSquadJiraConfig).not.toHaveBeenCalled();
  });

  it("merges the change and never takes assignees from the client", async () => {
    setSession(sessionFor("super_admin"));
    const res = await put({ projectKey: "NEW", assigneeMap: { "acc-x": "Someone" }, parentStoryFields: { branchName: "customfield_1" } });
    expect(res.status).toBe(200);
    const [squadId, saved] = vi.mocked(writeSquadJiraConfig).mock.calls[0];
    expect(squadId).toBe(HOME_SQUAD);
    expect(saved.projectKey).toBe("NEW");
    expect(saved.siteUrl).toBe(current.siteUrl);
    expect(saved.assigneeMap).toEqual(current.assigneeMap);
    expect(saved.assigneesSyncedAt).toBe(current.assigneesSyncedAt);
    expect(saved.parentStoryFields.branchName).toBe("customfield_1");
  });

  it("answers 400 for a site that is not a Jira Cloud address", async () => {
    setSession(sessionFor("super_admin"));
    const body = await expectApiError(await put({ siteUrl: "http://intranet.example.com:8080/jira" }), 400);
    expect(body.error).toContain("Jira Cloud address");
    expect(writeSquadJiraConfig).not.toHaveBeenCalled();
  });

  it("answers 400 VALIDATION for a bad body", async () => {
    setSession(sessionFor("super_admin"));
    const body = await expectApiError(await put({ projectKey: 42 }), 400, "VALIDATION");
    expect(body.error).toBe("Invalid Jira config payload.");
    expect(body.fields).toEqual(["projectKey"]);
  });

  it("hides internal error text behind the generic message", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(writeSquadJiraConfig).mockRejectedValue(internalError());
    await expectNoLeak(await put({ projectKey: "NEW" }), GENERIC_ROUTE_MESSAGE);
  });
});
