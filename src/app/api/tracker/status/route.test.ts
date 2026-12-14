import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  GENERIC_ROUTE_MESSAGE,
  HOME_SQUAD,
  internalError,
  isolateRouteTest,
  revokedSession,
  sessionFor,
  setSession,
  TEST_TRACKER_CREDENTIALS,
  testRegistry,
  type FakeTracker,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { getSessionJiraCredentials } from "@/lib/authz/sessionJiraCredentials";
import { getTracker, isJiraSiteConfigured, resolveJiraSiteUrl } from "@/lib/tracker";
import { GET } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/authz/sessionJiraCredentials", () => ({ getSessionJiraCredentials: vi.fn() }));
vi.mock("@/lib/tracker", async (importOriginal) => {
  const tracker = (await import("@/test/routeTestUtils")).createFakeTracker();
  return {
    ...(await importOriginal<typeof import("@/lib/tracker")>()),
    getTracker: () => tracker,
    resolveJiraSiteUrl: vi.fn(),
    isJiraSiteConfigured: vi.fn(),
  };
});

const tracker = getTracker() as unknown as FakeTracker;

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(resolveJiraSiteUrl).mockResolvedValue(TEST_TRACKER_CREDENTIALS.siteUrl);
  vi.mocked(isJiraSiteConfigured).mockResolvedValue(true);
  vi.mocked(getSessionJiraCredentials).mockResolvedValue(TEST_TRACKER_CREDENTIALS);
  tracker.verifyConnection.mockResolvedValue({ displayName: "Editor Person" });
});

describe("GET /api/tracker/status", () => {
  it("refuses no session and a revoked one", async () => {
    setSession(null);
    await expectApiError(await GET(apiRequest("/api/tracker/status")), 401, "UNAUTHENTICATED");
    setSession(revokedSession());
    await expectApiError(await GET(apiRequest("/api/tracker/status")), 401, "UNAUTHENTICATED");
    expect(getSessionJiraCredentials).not.toHaveBeenCalled();
  });

  it.each(["reviewer", "editor", "em", "super_admin"] as const)("reports a working connection to a %s", async (role) => {
    setSession(sessionFor(role));
    const res = await GET(apiRequest("/api/tracker/status"));
    expect(await res.json()).toEqual({
      configured: true,
      connected: true,
      siteUrl: TEST_TRACKER_CREDENTIALS.siteUrl,
      signedInJiraEmail: TEST_TRACKER_CREDENTIALS.email,
      jiraAccountId: `acc-${role}`,
      displayName: "Editor Person",
    });
    expect(getSessionJiraCredentials).toHaveBeenCalledWith(HOME_SQUAD);
    expect(tracker.verifyConnection).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS);
  });

  it("reports not connected without calling the tracker when the user has no token", async () => {
    setSession(sessionFor("editor"));
    vi.mocked(getSessionJiraCredentials).mockResolvedValue(null);
    const res = await GET(apiRequest("/api/tracker/status"));
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ connected: false, signedInJiraEmail: "editor@example.com", displayName: null });
    expect(tracker.verifyConnection).not.toHaveBeenCalled();
  });

  it("hides internal error text behind the generic message", async () => {
    setSession(sessionFor("editor"));
    tracker.verifyConnection.mockRejectedValue(internalError());
    await expectNoLeak(await GET(apiRequest("/api/tracker/status")), GENERIC_ROUTE_MESSAGE);
  });
});
