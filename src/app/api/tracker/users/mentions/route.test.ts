import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  HOME_SQUAD,
  internalError,
  isolateRouteTest,
  rolesExcept,
  sessionFor,
  setSession,
  TEST_TRACKER_CREDENTIALS,
  testRegistry,
  type FakeTracker,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { getTracker, readSquadJiraConfig } from "@/lib/tracker";
import { defaultSquadJiraConfig } from "@/lib/tracker/shared";
import { GET } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/authz/sessionJiraCredentials", () => ({ requireJiraApiCredentials: vi.fn() }));
vi.mock("@/lib/tracker", async (importOriginal) => {
  const tracker = (await import("@/test/routeTestUtils")).createFakeTracker();
  return {
    ...(await importOriginal<typeof import("@/lib/tracker")>()),
    getTracker: () => tracker,
    readSquadJiraConfig: vi.fn(),
  };
});

const tracker = getTracker() as unknown as FakeTracker;
const config = defaultSquadJiraConfig();
const users = [{ accountId: "acc-2", displayName: "Dev Two" }];

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(requireJiraApiCredentials).mockResolvedValue(TEST_TRACKER_CREDENTIALS);
  vi.mocked(readSquadJiraConfig).mockResolvedValue(config);
  tracker.users.suggestMentions.mockResolvedValue(users);
});

describe("GET /api/tracker/users/mentions", () => {
  it.each([null, ...rolesExcept("editor", "em", "super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await GET(apiRequest("/api/tracker/users/mentions?q=dev")), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(tracker.users.suggestMentions).not.toHaveBeenCalled();
  });

  it("suggests people for an editor, using the squad's settings", async () => {
    setSession(sessionFor("editor"));
    const res = await GET(apiRequest("/api/tracker/users/mentions?q=%20dev%20"));
    expect(await res.json()).toEqual({ users });
    expect(readSquadJiraConfig).toHaveBeenCalledWith(HOME_SQUAD);
    expect(tracker.users.suggestMentions).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS, config, "dev");
  });

  it("answers 400 for search text over 200 characters", async () => {
    setSession(sessionFor("editor"));
    const body = await expectApiError(await GET(apiRequest(`/api/tracker/users/mentions?q=${"a".repeat(201)}`)), 400);
    expect(body.error).toBe("Search text is too long.");
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    tracker.users.suggestMentions.mockRejectedValue(internalError());
    await expectNoLeak(await GET(apiRequest("/api/tracker/users/mentions?q=dev")), "Failed to search people to mention.");
  });
});
