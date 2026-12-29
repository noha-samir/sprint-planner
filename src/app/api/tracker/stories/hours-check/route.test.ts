/** Route tests for POST /api/tracker/stories/hours-check (the check before Push: J-1 hours and what stops a Push). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  HOME_SQUAD,
  internalError,
  isolateRouteTest,
  rolesExcept,
  SECRET_ERROR_TEXT,
  sessionFor,
  setSession,
  testRegistry,
  type FakeTracker,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { getTracker, readSquadJiraConfig } from "@/lib/tracker";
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
const rules = { ...EMPTY_JIRA_HOURS_RULES, neededFor: { ...EMPTY_JIRA_HOURS_RULES.neededFor, reviewTime: ["Ready for Testing"] } };
const tasks = [
  { id: "t1", storyName: "Checkout", storyLink: "NOR-1" },
  { id: "t2", storyName: "Search", storyLink: "NOR-5" },
];
const asked = { taskId: "t1", parentKey: "NOR-1", asks: [{ issueKey: "NOR-2", issueLabel: "[BE] API", field: "reviewTime" }], summedOnStory: ["reviewTime"] };
const post = (body: unknown) => POST(apiRequest("/api/tracker/stories/hours-check", { method: "POST", body }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(readSquadJiraConfig).mockResolvedValue(squadConfig);
  vi.mocked(readJiraHoursRules).mockResolvedValue(rules);
  tracker.stories.checkHours.mockImplementation(async (task: { id: string }) => (task.id === "t1" ? asked : null));
  tracker.stories.checkPush.mockResolvedValue([]);
});

describe("POST /api/tracker/stories/hours-check", () => {
  it.each([null, ...rolesExcept("editor", "em", "super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await post({ tasks }), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(tracker.stories.checkHours).not.toHaveBeenCalled();
  });

  it("lists only the stories with empty hours, checked with the squad's settings and the caller", async () => {
    setSession(sessionFor("em"));
    expect(await (await post({ tasks })).json()).toEqual({ stories: [asked], problems: [] });
    expect(tracker.stories.checkHours).toHaveBeenCalledTimes(2);
    expect(tracker.stories.checkPush).toHaveBeenCalledWith(expect.objectContaining({ id: "t2" }), squadConfig, {
      squadId: HOME_SQUAD,
      email: "em@example.com",
    });
    expect(tracker.stories.checkHours).toHaveBeenCalledWith(expect.objectContaining({ id: "t1" }), squadConfig, rules, {
      squadId: HOME_SQUAD,
      email: "em@example.com",
    });
  });

  it("asks for no hours when no rules are set, but still checks what would stop the Push", async () => {
    setSession(sessionFor("em"));
    vi.mocked(readJiraHoursRules).mockResolvedValue(EMPTY_JIRA_HOURS_RULES);
    expect(await (await post({ tasks })).json()).toEqual({ stories: [], problems: [] });
    expect(tracker.stories.checkHours).not.toHaveBeenCalled();
    expect(tracker.stories.checkPush).toHaveBeenCalledTimes(2);
  });

  it("returns the problems that stop the Push", async () => {
    setSession(sessionFor("em"));
    const problem = {
      taskId: "t2",
      parentKey: "NOR-5",
      issueKey: "NOR-6",
      issueLabel: "[BE] API",
      fromStatus: "Blocked",
      toStatus: "Done",
      available: ["To Do"],
      reason: "This sub-task is Blocked.",
    };
    tracker.stories.checkPush.mockImplementation(async (task: { id: string }) => (task.id === "t2" ? [problem] : []));
    expect(await (await post({ tasks })).json()).toEqual({ stories: [asked], problems: [problem] });
  });

  it("turns a story Jira could not be read for into a problem, without leaking the error", async () => {
    setSession(sessionFor("em"));
    tracker.stories.checkPush.mockImplementation(async (task: { id: string }) => {
      if (task.id === "t2") throw internalError();
      return [];
    });
    const body = await (await post({ tasks })).json();
    expect(body.stories).toEqual([asked]);
    expect(body.problems).toEqual([
      expect.objectContaining({ taskId: "t2", parentKey: "NOR-5", reason: "Could not check this story in Jira. Try again in a moment." }),
    ]);
    expect(JSON.stringify(body)).not.toContain(SECRET_ERROR_TEXT);
  });

  it("answers 400 without tasks or with more than 100", async () => {
    setSession(sessionFor("em"));
    await expectApiError(await post({ tasks: [] }), 400, "VALIDATION");
    const many = Array.from({ length: 101 }, (_, i) => ({ id: `t${i}`, storyName: "x", storyLink: `NOR-${i + 1}` }));
    await expectApiError(await post({ tasks: many }), 400, "VALIDATION");
  });

  it("hides a settings read failure", async () => {
    setSession(sessionFor("em"));
    vi.mocked(readJiraHoursRules).mockRejectedValue(internalError());
    await expectNoLeak(await post({ tasks }), "Could not check the hours in Jira.");
  });
});
