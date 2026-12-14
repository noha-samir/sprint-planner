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
import { getTracker, JiraApiError } from "@/lib/tracker";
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
const task = (id: string, key: string, jiraSprintState: string | null) => ({
  id,
  storyName: `Story ${id}`,
  storyLink: key,
  jiraSprintState,
});
const post = (body: unknown) => POST(apiRequest("/api/tracker/backlog/stories", { method: "POST", body }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(requireJiraApiCredentials).mockResolvedValue(TEST_TRACKER_CREDENTIALS);
  tracker.sprints.moveToBacklog.mockResolvedValue(undefined);
});

describe("POST /api/tracker/backlog/stories", () => {
  it.each([null, ...rolesExcept("editor", "em", "super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await post({ tasks: [task("t1", "NOR-1", "active")] }), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(tracker.sprints.moveToBacklog).not.toHaveBeenCalled();
  });

  it("moves active and future sprint stories to the backlog and skips the rest", async () => {
    setSession(sessionFor("em"));
    const res = await post({
      tasks: [task("t1", "NOR-1", "active"), task("t2", "NOR-2", "future"), task("t3", "NOR-3", "closed"), task("t4", "NOR-4", "none")],
    });
    expect(await res.json()).toEqual({
      cleared: [
        { taskId: "t1", storyName: "Story t1" },
        { taskId: "t2", storyName: "Story t2" },
      ],
      skipped: [
        { taskId: "t3", storyName: "Story t3", reason: "Only in a closed sprint" },
        { taskId: "t4", storyName: "Story t4", reason: "Already has no Jira sprint" },
      ],
    });
    expect(tracker.sprints.moveToBacklog).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS, "NOR-1");
  });

  it("does not load credentials when nothing is eligible", async () => {
    setSession(sessionFor("em"));
    await post({ tasks: [task("t3", "NOR-3", "closed")] });
    expect(requireJiraApiCredentials).not.toHaveBeenCalled();
  });

  it("reports a tracker refusal per story and hides unexpected errors", async () => {
    setSession(sessionFor("em"));
    tracker.sprints.moveToBacklog
      .mockRejectedValueOnce(new JiraApiError("Jira rejected the request. Check your API token and permissions.", 403))
      .mockRejectedValueOnce(internalError());
    const body = (await (await post({ tasks: [task("t1", "NOR-1", "active"), task("t2", "NOR-2", "active")] })).json()) as {
      skipped: Array<{ reason: string }>;
    };
    expect(body.skipped.map((s) => s.reason)).toEqual([
      "Jira rejected the request. Check your API token and permissions.",
      "Could not remove the Jira sprint",
    ]);
  });

  it("answers 400 VALIDATION for an empty list", async () => {
    setSession(sessionFor("em"));
    const body = await expectApiError(await post({ tasks: [] }), 400, "VALIDATION");
    expect(body.error).toBe("Invalid Jira sprint payload.");
  });

  it("hides internal error text when credentials cannot be loaded", async () => {
    setSession(sessionFor("em"));
    vi.mocked(requireJiraApiCredentials).mockRejectedValue(internalError());
    await expectNoLeak(await post({ tasks: [task("t1", "NOR-1", "active")] }), "Jira is not available for this squad.");
  });
});
