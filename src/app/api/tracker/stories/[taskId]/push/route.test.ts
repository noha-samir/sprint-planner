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
  type FakeTracker,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { getTracker, JiraApiError, readSquadJiraConfig } from "@/lib/tracker";
import { defaultSquadJiraConfig } from "@/lib/tracker/shared";
import { EMPTY_JIRA_HOURS_RULES } from "@/lib/settings/jiraHoursRules";
import { readJiraHoursRules } from "@/lib/settings/jiraHoursRulesStore";
import { POST } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/settings/jiraHoursRulesStore", () => ({ readJiraHoursRules: vi.fn() }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/tracker", async (importOriginal) => {
  const tracker = (await import("@/test/routeTestUtils")).createFakeTracker();
  return {
    ...(await importOriginal<typeof import("@/lib/tracker")>()),
    getTracker: () => tracker,
    readSquadJiraConfig: vi.fn(),
  };
});

const tracker = getTracker() as unknown as FakeTracker;
const squadConfig = defaultSquadJiraConfig();
const task = { id: "t1", storyName: "Checkout", storyLink: "NOR-1" };
const push = (body: unknown, taskId = "t1", squadId?: string) =>
  POST(apiRequest(`/api/tracker/stories/${taskId}/push`, { method: "POST", body, squadId }), {
    params: Promise.resolve({ taskId }),
  });

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(readSquadJiraConfig).mockResolvedValue(squadConfig);
  vi.mocked(readJiraHoursRules).mockResolvedValue(EMPTY_JIRA_HOURS_RULES);
  tracker.stories.push.mockResolvedValue({ created: 2, updated: 0 });
});

describe("POST /api/tracker/stories/[taskId]/push", () => {
  it.each([null, ...rolesExcept("editor", "em", "super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await push({ task }), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(tracker.stories.push).not.toHaveBeenCalled();
  });

  it("pushes with the squad's settings and the caller's identity", async () => {
    setSession(sessionFor("em"));
    expect(await (await push({ task })).json()).toEqual({ created: 2, updated: 0 });
    expect(readSquadJiraConfig).toHaveBeenCalledWith(HOME_SQUAD);
    expect(tracker.stories.push).toHaveBeenCalledWith(
      expect.objectContaining({ id: "t1" }),
      squadConfig,
      { squadId: HOME_SQUAD, email: "em@example.com" },
      { rules: EMPTY_JIRA_HOURS_RULES, values: {} },
    );
  });

  it("passes the shared hours rules and only the valid typed hours (J-1)", async () => {
    setSession(sessionFor("em"));
    const rules = { ...EMPTY_JIRA_HOURS_RULES, neededFor: { ...EMPTY_JIRA_HOURS_RULES.neededFor, reviewTime: ["Ready for Testing"] } };
    vi.mocked(readJiraHoursRules).mockResolvedValue(rules);
    const transitionHours = { "NOR-2": { reviewTime: 1.5, developmentActual: -1 }, "not a key": { reviewTime: 2 } };
    await push({ task, transitionHours });
    expect(tracker.stories.push).toHaveBeenCalledWith(expect.anything(), squadConfig, expect.anything(), {
      rules,
      values: { "NOR-2": { reviewTime: 1.5 } },
    });
  });

  it("refuses an EM when the header names another squad (403)", async () => {
    setSession(sessionFor("em"));
    await expectApiError(await push({ task }, "t1", OTHER_SQUAD), 403, "FORBIDDEN");
    expect(readSquadJiraConfig).not.toHaveBeenCalled();
  });

  it("answers 400 when the task does not match the URL id, and for no task", async () => {
    setSession(sessionFor("em"));
    await expectApiError(await push({ task }, "t9"), 400);
    await expectApiError(await push({ task: { storyName: "x" } }), 400, "VALIDATION");
  });

  it("passes on tracker messages and hides internal errors", async () => {
    setSession(sessionFor("em"));
    tracker.stories.push.mockRejectedValueOnce(new JiraApiError("Jira rate limit exceeded. Try again shortly.", 429));
    await expectApiError(await push({ task }), 429, "RATE_LIMITED");
    tracker.stories.push.mockRejectedValueOnce(internalError());
    await expectNoLeak(await push({ task }), "Failed to push subtasks to Jira");
  });

  it("hides a settings read failure behind the generic message", async () => {
    setSession(sessionFor("em"));
    vi.mocked(readSquadJiraConfig).mockRejectedValue(internalError());
    await expectNoLeak(await push({ task }), GENERIC_ROUTE_MESSAGE);
  });
});
