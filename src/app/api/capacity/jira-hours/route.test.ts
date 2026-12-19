/** Route tests for GET/POST /api/capacity/jira-hours: squad members only; the work is in the hours service. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  HOME_SQUAD,
  internalError,
  isolateRouteTest,
  OTHER_SQUAD,
  sessionFor,
  setSession,
  TEST_TRACKER_CREDENTIALS,
  testRegistry,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { loadCapacityJiraHours, refreshCapacityJiraHours } from "@/lib/capacity/jiraHoursService";
import { JiraApiError } from "@/lib/tracker";
import { GET, POST } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/authz/sessionJiraCredentials", () => ({ requireJiraApiCredentials: vi.fn() }));
vi.mock("@/lib/capacity/jiraHoursService", () => ({ loadCapacityJiraHours: vi.fn(), refreshCapacityJiraHours: vi.fn() }));

const result = {
  hours: { squadId: HOME_SQUAD, hoursByAccount: { "acc-1": 12 }, unassignedHours: 0, subtaskCount: 3, truncated: false, storyKeys: null, fetchedAt: "2026-12-15T10:00:00.000Z" },
  lent: [],
  warnings: [],
};

const get = (squadId?: string) => GET(apiRequest("/api/capacity/jira-hours", { squadId }));
const refresh = (squadId?: string) => POST(apiRequest("/api/capacity/jira-hours", { method: "POST", squadId }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(requireJiraApiCredentials).mockResolvedValue(TEST_TRACKER_CREDENTIALS);
  vi.mocked(loadCapacityJiraHours).mockResolvedValue(result);
  vi.mocked(refreshCapacityJiraHours).mockResolvedValue(result);
});

describe("GET /api/capacity/jira-hours", () => {
  it("refuses no session and another squad", async () => {
    setSession(null);
    await expectApiError(await get(), 401, "UNAUTHENTICATED");
    setSession(sessionFor("reviewer"));
    await expectApiError(await get(OTHER_SQUAD), 403, "FORBIDDEN");
  });

  it.each(["reviewer", "editor", "em", "super_admin"] as const)("returns the saved reads to a %s", async (role) => {
    setSession(sessionFor(role));
    expect(await (await get()).json()).toEqual(result);
    expect(loadCapacityJiraHours).toHaveBeenCalledWith(HOME_SQUAD);
    expect(refreshCapacityJiraHours).not.toHaveBeenCalled();
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    vi.mocked(loadCapacityJiraHours).mockRejectedValue(internalError());
    await expectNoLeak(await get(), "Could not load the Jira hours.");
  });
});

describe("POST /api/capacity/jira-hours", () => {
  it("refreshes with the caller's own Jira sign-in", async () => {
    setSession(sessionFor("reviewer"));
    expect(await (await refresh()).json()).toEqual(result);
    expect(refreshCapacityJiraHours).toHaveBeenCalledWith(HOME_SQUAD, TEST_TRACKER_CREDENTIALS);
  });

  it("passes on a setup message and hides internal errors", async () => {
    setSession(sessionFor("em"));
    vi.mocked(refreshCapacityJiraHours).mockRejectedValue(new JiraApiError("Set the Jira project first.", 400));
    expect((await expectApiError(await refresh(), 400)).error).toBe("Set the Jira project first.");
    vi.mocked(refreshCapacityJiraHours).mockRejectedValue(internalError());
    await expectNoLeak(await refresh(), "Could not read the open sprint from Jira.");
  });

  it("refuses another squad", async () => {
    setSession(sessionFor("em"));
    await expectApiError(await refresh(OTHER_SQUAD), 403, "FORBIDDEN");
    expect(refreshCapacityJiraHours).not.toHaveBeenCalled();
  });
});
