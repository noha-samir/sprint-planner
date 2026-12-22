/** Route tests for GET/PUT /api/settings/jira-hours (J-1: Jira hours fields that status changes need). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  internalError,
  isolateRouteTest,
  revokedSession,
  rolesExcept,
  sessionFor,
  setSession,
} from "@/test/routeTestUtils";
import { PublicError } from "@/lib/http/publicError";
import { EMPTY_JIRA_HOURS_RULES, type JiraHoursRules } from "@/lib/settings/jiraHoursRules";
import { readJiraHoursRules, writeJiraHoursRules } from "@/lib/settings/jiraHoursRulesStore";
import { GET, PUT } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/settings/jiraHoursRulesStore", () => ({
  readJiraHoursRules: vi.fn(),
  writeJiraHoursRules: vi.fn(),
}));

const stored: JiraHoursRules = {
  fieldIds: { developmentActual: "customfield_20001", testingActual: "", reviewTime: "" },
  neededFor: { ...EMPTY_JIRA_HOURS_RULES.neededFor, developmentActual: ["Ready for Review"] },
  reviewEstimatePercent: 10,
};

const put = (body: unknown) => PUT(apiRequest("/api/settings/jira-hours", { method: "PUT", body }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readJiraHoursRules).mockResolvedValue(stored);
  vi.mocked(writeJiraHoursRules).mockResolvedValue(stored);
});

describe("GET /api/settings/jira-hours", () => {
  it("refuses no session and a revoked one", async () => {
    setSession(null);
    await expectApiError(await GET(), 401, "UNAUTHENTICATED");
    setSession(revokedSession("em"));
    await expectApiError(await GET(), 401, "UNAUTHENTICATED");
  });

  it.each(["reviewer", "editor", "em", "super_admin"] as const)("lets a %s read the rules", async (role) => {
    setSession(sessionFor(role));
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(stored);
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    vi.mocked(readJiraHoursRules).mockRejectedValue(internalError());
    await expectNoLeak(await GET(), "Could not load the Jira hours settings.");
  });
});

describe("PUT /api/settings/jira-hours", () => {
  it.each([null, ...rolesExcept("super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await put(stored), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(writeJiraHoursRules).not.toHaveBeenCalled();
  });

  it("saves the rules", async () => {
    setSession(sessionFor("super_admin"));
    const res = await put(stored);
    expect(await res.json()).toEqual(stored);
    expect(writeJiraHoursRules).toHaveBeenCalledWith(stored);
  });

  it("passes on the store's validation message", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(writeJiraHoursRules).mockRejectedValue(new PublicError("Review Time in Hours: set its Jira field id first.", 400));
    const body = await expectApiError(await put(stored), 400);
    expect(body.error).toBe("Review Time in Hours: set its Jira field id first.");
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(writeJiraHoursRules).mockRejectedValue(internalError());
    await expectNoLeak(await put(stored), "Could not save the Jira hours settings.");
  });
});
