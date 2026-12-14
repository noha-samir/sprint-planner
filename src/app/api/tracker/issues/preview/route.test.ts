import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  HOME_SQUAD,
  internalError,
  isolateRouteTest,
  sessionFor,
  setSession,
  TEST_TRACKER_CREDENTIALS,
  testRegistry,
  type FakeTracker,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { getTracker, JiraApiError } from "@/lib/tracker";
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
  return { ...(await importOriginal<typeof import("@/lib/tracker")>()), getTracker: () => tracker };
});

const tracker = getTracker() as unknown as FakeTracker;
const preview = { key: "NOR-7", summary: "Checkout button", status: "In Progress" };

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(requireJiraApiCredentials).mockResolvedValue(TEST_TRACKER_CREDENTIALS);
  tracker.stories.preview.mockResolvedValue(preview);
});

describe("GET /api/tracker/issues/preview", () => {
  it("refuses a caller with no session", async () => {
    setSession(null);
    await expectApiError(await GET(apiRequest("/api/tracker/issues/preview?issueKey=NOR-7")), 401, "UNAUTHENTICATED");
    expect(tracker.stories.preview).not.toHaveBeenCalled();
  });

  it.each(["reviewer", "editor", "em", "super_admin"] as const)("previews an issue for a %s", async (role) => {
    setSession(sessionFor(role));
    const res = await GET(apiRequest("/api/tracker/issues/preview?issueKey=nor-7"));
    expect(await res.json()).toEqual(preview);
    expect(requireJiraApiCredentials).toHaveBeenCalledWith(HOME_SQUAD, `${role.replace("_", "-")}@example.com`);
    expect(tracker.stories.preview).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS, "NOR-7");
  });

  it("reads the key from a story link", async () => {
    setSession(sessionFor("reviewer"));
    const link = encodeURIComponent("https://north-example.atlassian.net/browse/NOR-7");
    await GET(apiRequest(`/api/tracker/issues/preview?storyLink=${link}`));
    expect(tracker.stories.preview).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS, "NOR-7");
  });

  it("answers 400 without a usable key", async () => {
    setSession(sessionFor("reviewer"));
    const body = await expectApiError(await GET(apiRequest("/api/tracker/issues/preview?issueKey=hello")), 400);
    expect(body.error).toBe("A valid Jira issue key or story link is required.");
  });

  it("passes on a missing-token message, and hides internal errors", async () => {
    setSession(sessionFor("reviewer"));
    vi.mocked(requireJiraApiCredentials).mockRejectedValueOnce(new JiraApiError("Connect Jira first.", 401));
    await expectApiError(await GET(apiRequest("/api/tracker/issues/preview?issueKey=NOR-7")), 401);
    tracker.stories.preview.mockRejectedValueOnce(internalError());
    await expectNoLeak(await GET(apiRequest("/api/tracker/issues/preview?issueKey=NOR-7")), "Failed to load Jira issue preview.");
  });
});
