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
const sprint12 = { jiraSprintId: 12, jiraSprintName: "NOR Sprint 12" };
const sprint13 = { jiraSprintId: 13, jiraSprintName: "NOR Sprint 13" };
const task = (id: string, key: string, jiraSprintState: string | null = null) => ({
  id,
  storyName: `Story ${id}`,
  storyLink: `https://north-example.atlassian.net/browse/${key}`,
  jiraSprintState,
});
const post = (body: unknown) => POST(apiRequest("/api/tracker/sprint/stories", { method: "POST", body }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(requireJiraApiCredentials).mockResolvedValue(TEST_TRACKER_CREDENTIALS);
  tracker.sprints.listOpen.mockResolvedValue([sprint12]);
  tracker.sprints.moveIssues.mockResolvedValue(undefined);
  tracker.sprints.moveIssue.mockResolvedValue(undefined);
});

describe("POST /api/tracker/sprint/stories", () => {
  it.each([null, ...rolesExcept("editor", "em", "super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await post({ tasks: [task("t1", "NOR-1")] }), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(tracker.sprints.moveIssues).not.toHaveBeenCalled();
  });

  it("adds stories to the one open sprint, in batches, and skips ineligible ones", async () => {
    setSession(sessionFor("editor"));
    const res = await post({
      tasks: [task("t1", "NOR-1"), task("t2", "NOR-2"), task("t3", "NOR-3"), task("t4", "NOR-4", "active"), { id: "t5", storyName: "No link" }],
    });
    const body = (await res.json()) as { added: Array<{ taskId: string }>; skipped: Array<{ taskId: string; reason: string }> };
    expect(body.added.map((a) => a.taskId)).toEqual(["t1", "t2", "t3"]);
    expect(body.skipped).toEqual([
      { taskId: "t4", storyName: "Story t4", reason: "Already in the open Jira sprint" },
      { taskId: "t5", storyName: "No link", reason: "No Jira link" },
    ]);
    // The fake tracker's batch size is 2.
    expect(tracker.sprints.moveIssues).toHaveBeenNthCalledWith(1, TEST_TRACKER_CREDENTIALS, 12, ["NOR-1", "NOR-2"]);
    expect(tracker.sprints.moveIssues).toHaveBeenNthCalledWith(2, TEST_TRACKER_CREDENTIALS, 12, ["NOR-3"]);
  });

  it("asks which sprint when a project has more than one open", async () => {
    setSession(sessionFor("em"));
    tracker.sprints.listOpen.mockResolvedValue([sprint12, sprint13]);
    const body = (await (await post({ tasks: [task("t1", "NOR-1")] })).json()) as Record<string, unknown>;
    expect(body.choices).toEqual([{ projectKey: "NOR", storyCount: 1, sprints: [sprint12, sprint13] }]);
    expect(tracker.sprints.moveIssues).not.toHaveBeenCalled();

    await post({ tasks: [task("t1", "NOR-1")], sprintIdByProject: { NOR: 13 } });
    expect(tracker.sprints.moveIssues).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS, 13, ["NOR-1"]);
  });

  it("retries a rejected batch one by one and reports each failure safely", async () => {
    setSession(sessionFor("editor"));
    tracker.sprints.moveIssues.mockRejectedValue(new Error("batch"));
    tracker.sprints.moveIssue
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new JiraApiError("Jira issue was not found.", 404));
    const body = (await (await post({ tasks: [task("t1", "NOR-1"), task("t2", "NOR-2")] })).json()) as {
      added: Array<{ taskId: string }>;
      skipped: Array<{ taskId: string; reason: string }>;
    };
    expect(body.added.map((a) => a.taskId)).toEqual(["t1"]);
    expect(body.skipped).toEqual([{ taskId: "t2", storyName: "Story t2", reason: "Jira issue was not found." }]);
  });

  it("never returns raw tracker errors in the per-story reasons", async () => {
    setSession(sessionFor("editor"));
    tracker.sprints.listOpen.mockRejectedValue(internalError());
    const body = (await (await post({ tasks: [task("t1", "NOR-1")] })).json()) as { skipped: Array<{ reason: string }> };
    expect(body.skipped[0].reason).toBe("Could not read the open Jira sprint");
  });

  it("answers 400 VALIDATION for an empty list or a bad sprint id", async () => {
    setSession(sessionFor("editor"));
    await expectApiError(await post({ tasks: [] }), 400, "VALIDATION");
    await expectApiError(await post({ tasks: [task("t1", "NOR-1")], sprintIdByProject: { NOR: -1 } }), 400, "VALIDATION");
  });

  it("hides internal error text when credentials cannot be loaded", async () => {
    setSession(sessionFor("editor"));
    vi.mocked(requireJiraApiCredentials).mockRejectedValue(internalError());
    await expectNoLeak(await post({ tasks: [task("t1", "NOR-1")] }), "Jira is not available for this squad.");
  });
});
