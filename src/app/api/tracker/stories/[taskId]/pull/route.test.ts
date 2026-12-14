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
  testRegistry,
  type FakeTracker,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { getTracker, JiraApiError, loadPullContext } from "@/lib/tracker";
import { defaultSquadJiraConfig } from "@/lib/tracker/shared";
import { POST } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/tracker", async (importOriginal) => {
  const tracker = (await import("@/test/routeTestUtils")).createFakeTracker();
  return {
    ...(await importOriginal<typeof import("@/lib/tracker")>()),
    getTracker: () => tracker,
    loadPullContext: vi.fn(),
  };
});

const tracker = getTracker() as unknown as FakeTracker;
const squadConfig = defaultSquadJiraConfig();
const task = { id: "t1", storyName: "Checkout", storyLink: "NOR-1" };
const people = [{ name: "Dev One", type: "BE" }];
const pull = (body: unknown, taskId = "t1") =>
  POST(apiRequest(`/api/tracker/stories/${taskId}/pull`, { method: "POST", body }), { params: Promise.resolve({ taskId }) });

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(loadPullContext).mockResolvedValue({ squadConfig, emAccountId: "acc-em", pmAccountIds: ["acc-pm"] });
  tracker.stories.pull.mockResolvedValue({ task: { ...task, status: "IN_PROGRESS" } });
});

describe("POST /api/tracker/stories/[taskId]/pull", () => {
  it.each([null, ...rolesExcept("editor", "em", "super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await pull({ task }), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(tracker.stories.pull).not.toHaveBeenCalled();
  });

  it("pulls the task with the squad's context and the caller's identity", async () => {
    setSession(sessionFor("editor"));
    const res = await pull({ task, plannerPeople: people });
    expect(await res.json()).toEqual({ task: { ...task, status: "IN_PROGRESS" } });
    expect(loadPullContext).toHaveBeenCalledWith(HOME_SQUAD);
    expect(tracker.stories.pull).toHaveBeenCalledWith(
      expect.objectContaining({ id: "t1" }),
      squadConfig,
      people,
      "acc-em",
      ["acc-pm"],
      { squadId: HOME_SQUAD, email: "editor@example.com" },
    );
  });

  it("answers 400 when the task does not match the URL id", async () => {
    setSession(sessionFor("editor"));
    const body = await expectApiError(await pull({ task }, "t2"), 400);
    expect(body.error).toBe("Task payload is required and must match the URL id");
  });

  it("answers 400 VALIDATION without a task", async () => {
    setSession(sessionFor("editor"));
    const body = await expectApiError(await pull({}), 400, "VALIDATION");
    expect(body.error).toBe("Invalid pull payload.");
  });

  it("maps tracker, database-busy and unexpected failures to safe answers", async () => {
    setSession(sessionFor("editor"));
    tracker.stories.pull.mockRejectedValueOnce(new JiraApiError("Jira issue was not found.", 404));
    expect((await expectApiError(await pull({ task }), 404)).error).toBe("Jira issue was not found.");

    vi.mocked(loadPullContext).mockRejectedValueOnce(Object.assign(new Error("pool timeout"), { code: "P2024" }));
    await expectApiError(await pull({ task }), 503, "UNAVAILABLE");

    tracker.stories.pull.mockRejectedValueOnce(internalError());
    await expectNoLeak(await pull({ task }), "Failed to pull task from Jira");
  });
});
