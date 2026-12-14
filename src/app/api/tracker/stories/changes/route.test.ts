import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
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
import { getTracker } from "@/lib/tracker";
import { POST } from "./route";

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
const tasks = [{ taskId: "t1", storyLink: "NOR-1", lastPulledAt: "2026-12-01T00:00:00.000Z", lastPushedAt: null }];
const changed = [{ taskId: "t1", keys: ["NOR-1"], latestUpdatedAt: "2026-12-02T00:00:00.000Z", neverPulled: false }];
const post = (body: unknown) => POST(apiRequest("/api/tracker/stories/changes", { method: "POST", body }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(requireJiraApiCredentials).mockResolvedValue(TEST_TRACKER_CREDENTIALS);
  tracker.stories.findRemoteChanges.mockResolvedValue(changed);
});

describe("POST /api/tracker/stories/changes", () => {
  it.each([null, ...rolesExcept("editor", "em", "super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await post({ tasks }), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(tracker.stories.findRemoteChanges).not.toHaveBeenCalled();
  });

  it("returns the stories that changed in the tracker", async () => {
    setSession(sessionFor("editor"));
    expect(await (await post({ tasks })).json()).toEqual({ changed });
    expect(tracker.stories.findRemoteChanges).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS, tasks);
  });

  it("answers 502 UPSTREAM when the tracker search gives no answer", async () => {
    setSession(sessionFor("editor"));
    tracker.stories.findRemoteChanges.mockResolvedValue(null);
    await expectApiError(await post({ tasks }), 502, "UPSTREAM");
  });

  it("answers 400 VALIDATION for an empty list", async () => {
    setSession(sessionFor("editor"));
    const body = await expectApiError(await post({ tasks: [] }), 400, "VALIDATION");
    expect(body.error).toBe("Invalid remote-change check payload.");
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    tracker.stories.findRemoteChanges.mockRejectedValue(internalError());
    await expectNoLeak(await post({ tasks }), "Could not check Jira for newer changes");
  });
});
