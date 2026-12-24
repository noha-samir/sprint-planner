import { describe, expect, it, vi } from "vitest";
import type { Task } from "@/lib/scheduler/types";
import {
  extractJiraUserField,
  formatBulkPullConfirmMessage,
  formatBulkPullSummary,
  resolveHoursForDiscoveredTask,
  resolvePlannerNameFromJiraUser,
  syncTaskFromJira,
} from "./pullFromJira";
import { defaultSquadJiraConfig } from "./types";
import { listParentSubtasks } from "./discoverSubtasks";

vi.mock("@/lib/authz/sessionJiraCredentials", () => ({
  requireJiraApiCredentials: async () => ({
    siteUrl: "https://test.atlassian.net",
    email: "a@b.co",
    apiToken: "x",
  }),
}));

vi.mock("./client", async (importOriginal) => ({
  // The real fetch helper, so the stubbed global fetch below still answers.
  jiraFetch: (await importOriginal<typeof import("./client")>()).jiraFetch,
  JiraApiError: class JiraApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
}));

vi.mock("./discoverSubtasks", async () => {
  const actual = await vi.importActual<typeof import("./discoverSubtasks")>("./discoverSubtasks");
  return {
    ...actual,
    listParentSubtasks: vi.fn(async () => [
      { key: "ABC-10", summary: "[FE] Pricing" },
      { key: "ABC-11", summary: "[BE] Pricing" },
      { key: "ABC-12", summary: "[MO] Pricing" },
    ]),
  };
});

const mockedListParentSubtasks = vi.mocked(listParentSubtasks);
vi.mock("./credentials", async () => {
  const actual = await vi.importActual<typeof import("./credentials")>("./credentials");
  return {
    ...actual,
    jiraRestApiBase: () => "https://test.atlassian.net/rest/api/3",
    buildJiraBasicAuthHeader: () => "Basic xxx",
  };
});

const baseTask = (overrides: Partial<Task> = {}): Task => ({
  id: "task-1",
  storyName: "Pricing",
  storyLink: "https://example.atlassian.net/browse/ABC-1",
  poPriority: null,
  feDevs: [],
  feHours: 0,
  beDevs: [],
  beHours: 0,
  androidDevs: [],
  androidHours: 0,
  iosDevs: [],
  iosHours: 0,
  needsIos: false,
  integrationHours: 0,
  qcs: [],
  productManagers: [],
  qcHours: 0,
  bufferHours: 0,
  status: "To Do",
  ...overrides,
});

describe("resolvePlannerNameFromJiraUser", () => {
  it("prefers assigneeMap then roster fuzzy match", () => {
    expect(
      resolvePlannerNameFromJiraUser(
        { accountId: "acc-1", displayName: "Casey Morgan" },
        { Casey: "acc-1" },
        [{ name: "Casey" }],
      ),
    ).toEqual({ name: "Casey" });

    expect(
      resolvePlannerNameFromJiraUser({ displayName: "Jordan Lee" }, {}, [
        { name: "Lee", nickname: "Jo" },
      ]),
    ).toEqual({ name: "Lee" });
  });

  it("returns null when unmapped so roster identity is preserved", () => {
    expect(resolvePlannerNameFromJiraUser({ displayName: "Someone" }, {}, [])).toBeNull();
  });
});

describe("resolveHoursForDiscoveredTask", () => {
  it("imports estimate hours without auto-assigning the Jira assignee to FE/BE/QC", () => {
    const result = resolveHoursForDiscoveredTask(
      "acc-be",
      7200,
      { Morgan: "acc-be" },
      [{ name: "Morgan", type: "BE" }],
    );
    expect(result.feHours).toBe(2);
    expect(result.beHours).toBe(0);
    expect(result.feDevs).toEqual([]);
    expect(result.beDevs).toEqual([]);
    expect(result.qcs).toEqual([]);
    expect(result.androidDevs).toEqual([]);
    expect(result.iosDevs).toEqual([]);
  });
});

describe("extractJiraUserField", () => {
  it("reads user objects and plain strings", () => {
    expect(extractJiraUserField({ accountId: "a1", displayName: "Jamie" })).toEqual({
      accountId: "a1",
      displayName: "Jamie",
    });
    expect(extractJiraUserField("Riley")).toEqual({ displayName: "Riley" });
  });
});

describe("syncTaskFromJira", () => {
  it("maps parent status, QC, and FE/BE subtasks into a planner patch", async () => {
    const config = defaultSquadJiraConfig();
    config.parentStoryFields = {
      ...config.parentStoryFields,
      developmentEstimateHours: "customfield_10001",
      testingEstimateHours: "customfield_10002",
      qcEngineer: "customfield_10003",
      productManager: "customfield_10004",
      branchName: "customfield_10005",
    };
    config.assigneeMap = { Casey: "acc-fe", Morgan: "acc-be", Reese: "acc-mo", Riley: "acc-qc" };

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/issue/ABC-1?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              status: { name: "In Progress" },
              customfield_10002: 3,
              customfield_10003: { accountId: "acc-qc", displayName: "Riley Chen" },
            },
          }),
        };
      }
      if (url.includes("/issue/ABC-10?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              assignee: { accountId: "acc-fe", displayName: "Casey" },
              timetracking: { originalEstimateSeconds: 14400 },
              customfield_10001: 4,
            },
          }),
        };
      }
      if (url.includes("/issue/ABC-11?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              assignee: { accountId: "acc-be", displayName: "Morgan" },
              timetracking: { originalEstimateSeconds: 28800 },
              customfield_10001: 8,
            },
          }),
        };
      }
      if (url.includes("/issue/ABC-12?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              assignee: { accountId: "acc-mo", displayName: "Reese" },
              timetracking: { originalEstimateSeconds: 18000 },
              customfield_10001: 5,
            },
          }),
        };
      }
      return { ok: false, text: async () => "missing" };
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await syncTaskFromJira(baseTask(), config, [
      { name: "Casey" },
      { name: "Morgan" },
      { name: "Reese" },
      { name: "Riley" },
    ]);
    expect(result.patch.status).toBe("In Progress");
    expect(result.patch.qcHours).toBe(3);
    expect(result.patch.qcs).toEqual(["Riley"]);
    expect(result.patch.feHours).toBe(4);
    expect(result.patch.feDevs).toEqual(["Casey"]);
    expect(result.patch.beHours).toBe(8);
    expect(result.patch.beDevs).toEqual(["Morgan"]);
    expect(result.patch.androidHours).toBe(5);
    expect(result.patch.androidDevs).toEqual(["Reese"]);
    expect(result.jira.subtasks).toHaveLength(3);
    expect(result.jira.lastPulledAt).toBeTruthy();
    expect(result.patch.jiraAssigneeName).toBeNull();
    vi.unstubAllGlobals();
  });

  it("stops and names the other squad when Jira's Squad field gives the story to another squad", async () => {
    mockedListParentSubtasks.mockClear();
    const config = defaultSquadJiraConfig();
    config.subtaskSquadFieldId = "customfield_100";
    config.subtaskSquadOptionId = "5";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          fields: { status: { name: "In Progress" }, customfield_100: { id: "7", value: "Squad B" } },
        }),
      })),
    );

    const result = await syncTaskFromJira(baseTask(), config);

    expect(result.otherSquad).toBe("Squad B");
    expect(result.patch).toEqual({});
    expect(result.jira.parentIssueKey).toBe("ABC-1");
    expect(mockedListParentSubtasks).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("pulls as usual when the Squad field names this squad", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([]);
    const config = defaultSquadJiraConfig();
    config.subtaskSquadFieldId = "customfield_100";
    config.subtaskSquadOptionId = "5";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          fields: { status: { name: "In Progress" }, customfield_100: [{ id: "5", value: "Squad A" }] },
        }),
      })),
    );

    const result = await syncTaskFromJira(baseTask(), config);

    expect(result.otherSquad).toBeUndefined();
    expect(result.patch.status).toBe("In Progress");
    vi.unstubAllGlobals();
  });

  it("replaces the dashboard story name with the Jira summary", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          fields: { summary: "  Live tracking data foundation  ", status: { name: "To Do" } },
        }),
      })),
    );

    const result = await syncTaskFromJira(baseTask({ storyName: "Old title" }), defaultSquadJiraConfig());

    expect(result.patch.storyName).toBe("Live tracking data foundation");
    expect(result.jira.syncedFields?.storyName).toBe("Live tracking data foundation");
    vi.unstubAllGlobals();
  });

  it("saves the Jira issue's own assignee: roster name when mapped, Jira display name otherwise", async () => {
    const pullWithParentAssignee = async (assignee: { accountId: string; displayName: string }) => {
      mockedListParentSubtasks.mockResolvedValueOnce([]);
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) =>
          url.includes("/issue/ABC-1?")
            ? {
                ok: true,
                json: async () => ({
                  fields: { status: { name: "In Progress" }, issuetype: { name: "Technical Task" }, assignee },
                }),
              }
            : { ok: false, text: async () => "missing" },
        ),
      );
      const config = { ...defaultSquadJiraConfig(), assigneeMap: { "Parker Quinn": "acc-pq" } };
      const result = await syncTaskFromJira(baseTask(), config, [{ name: "Parker Quinn", type: "BE" }]);
      vi.unstubAllGlobals();
      return result.patch.jiraAssigneeName;
    };

    await expect(pullWithParentAssignee({ accountId: "acc-pq", displayName: "P. Quinn" })).resolves.toBe(
      "Parker Quinn",
    );
    await expect(pullWithParentAssignee({ accountId: "acc-x", displayName: "Guest Engineer" })).resolves.toBe(
      "Guest Engineer",
    );
  });

  it("rejects Discoped stories", async () => {
    await expect(syncTaskFromJira(baseTask({ status: "Discoped" }), defaultSquadJiraConfig())).rejects.toThrow(
      /Discoped/,
    );
  });

  it("does not warn for missing Mobile when dashboard has no Android/IOS assignee", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([
      { key: "ABC-10", summary: "[FE] Pricing" },
      { key: "ABC-11", summary: "[BE] Pricing" },
    ]);

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/issue/ABC-1?")) {
        return {
          ok: true,
          json: async () => ({ fields: { status: { name: "To Do" } } }),
        };
      }
      if (url.includes("/issue/ABC-10?") || url.includes("/issue/ABC-11?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              assignee: null,
              timetracking: { originalEstimateSeconds: 3600 },
            },
          }),
        };
      }
      return { ok: false, text: async () => "missing" };
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await syncTaskFromJira(baseTask(), defaultSquadJiraConfig());
    expect(result.warnings.some((w) => /Android|IOS|MO/i.test(w))).toBe(false);
    expect(result.warnings).not.toContain("No Android subtask");
    expect(result.warnings).not.toContain("No IOS subtask");
    vi.unstubAllGlobals();
  });

  it("warns for missing Mobile when dashboard already has Android/IOS assignees", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([
      { key: "ABC-10", summary: "[FE] Pricing" },
      { key: "ABC-11", summary: "[BE] Pricing" },
    ]);

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/issue/ABC-1?")) {
        return {
          ok: true,
          json: async () => ({ fields: { status: { name: "To Do" } } }),
        };
      }
      if (url.includes("/issue/ABC-10?") || url.includes("/issue/ABC-11?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              assignee: null,
              timetracking: { originalEstimateSeconds: 3600 },
            },
          }),
        };
      }
      return { ok: false, text: async () => "missing" };
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await syncTaskFromJira(
      baseTask({ androidDevs: ["Hayes"], iosDevs: ["Linden"] }),
      defaultSquadJiraConfig(),
    );
    expect(result.warnings).toContain("No Android subtask");
    expect(result.warnings).toContain("No IOS subtask");
    vi.unstubAllGlobals();
  });

  it("still warns for missing FE/BE even with empty dashboard assignees", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([]);

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/issue/ABC-1?")) {
        return {
          ok: true,
          json: async () => ({ fields: { status: { name: "To Do" } } }),
        };
      }
      return { ok: false, text: async () => "missing" };
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await syncTaskFromJira(baseTask(), defaultSquadJiraConfig());
    expect(result.warnings).toContain("No FE subtask");
    expect(result.warnings).toContain("No BE subtask");
    expect(result.warnings).not.toContain("No Android subtask");
    expect(result.warnings).not.toContain("No IOS subtask");
    vi.unstubAllGlobals();
  });

  it("applies Story parent Dev hours when no role subtask hours", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([]);

    const config = defaultSquadJiraConfig();
    config.parentStoryFields = {
      ...config.parentStoryFields,
      developmentEstimateHours: "customfield_10001",
      testingEstimateHours: "customfield_10002",
      qcEngineer: "customfield_10003",
      productManager: "customfield_10004",
      branchName: "customfield_10005",
    };
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/issue/ABC-1?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              status: { name: "To Do" },
              issuetype: { name: "Story" },
              customfield_10001: 8,
              customfield_10002: 3,
            },
          }),
        };
      }
      return { ok: false, text: async () => "missing" };
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await syncTaskFromJira(baseTask({ issueType: "Story" }), config);
    expect(result.warnings.some((warning) => /Parent Dev/.test(warning))).toBe(false);
    expect(result.patch.feHours).toBe(8);
    expect(result.patch.qcHours).toBe(3);
    vi.unstubAllGlobals();
  });

  it("applies parent Dev hours for Technical Task without requiring FE/BE subtasks", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([]);

    const config = defaultSquadJiraConfig();
    config.parentStoryFields = {
      ...config.parentStoryFields,
      developmentEstimateHours: "customfield_10001",
      testingEstimateHours: "customfield_10002",
      qcEngineer: "customfield_10003",
      productManager: "customfield_10004",
      branchName: "customfield_10005",
    };
    config.assigneeMap = { Jordan: "acc-dev" };
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/issue/ABC-1?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              status: { name: "To Do" },
              issuetype: { name: "Technical Task" },
              assignee: { accountId: "acc-dev", displayName: "Jordan" },
              customfield_10001: 8,
              customfield_10002: 3,
            },
          }),
        };
      }
      return { ok: false, text: async () => "missing" };
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await syncTaskFromJira(
      baseTask({ issueType: "Technical Task", feDevs: ["OldFe"], beDevs: ["OldBe"], beHours: 4 }),
      config,
      [{ name: "Jordan", type: "FE" }],
    );
    expect(result.warnings).not.toContain("No FE subtask");
    expect(result.warnings).not.toContain("No BE subtask");
    expect(result.warnings.some((warning) => /Parent Dev/.test(warning))).toBe(false);
    expect(result.patch.feHours).toBe(8);
    expect(result.patch.qcHours).toBe(3);
    expect(result.patch.feDevs).toEqual([]);
    expect(result.patch.beDevs).toEqual([]);
    expect(result.patch.beHours).toBe(0);
    expect(result.patch.issueType).toBe("Technical Task");
    vi.unstubAllGlobals();
  });

  it("keeps FE/BE subtasks in Jira meta for Technical Task but not as planner FE/BE assignees", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([
      { key: "ABC-10", summary: "[FE] Tech" },
      { key: "ABC-11", summary: "[BE] Tech" },
    ]);

    const config = defaultSquadJiraConfig();
    config.parentStoryFields = {
      ...config.parentStoryFields,
      developmentEstimateHours: "customfield_10001",
      testingEstimateHours: "customfield_10002",
      qcEngineer: "customfield_10003",
      productManager: "customfield_10004",
      branchName: "customfield_10005",
    };
    config.assigneeMap = { Jordan: "acc-dev", Casey: "acc-fe", Morgan: "acc-be" };
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/issue/ABC-1?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              status: { name: "To Do" },
              issuetype: { name: "Technical Task" },
              assignee: { accountId: "acc-dev", displayName: "Jordan" },
              customfield_10001: 8,
            },
          }),
        };
      }
      if (url.includes("/issue/ABC-10?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              assignee: { accountId: "acc-fe", displayName: "Casey" },
              timetracking: { originalEstimateSeconds: 7200 },
            },
          }),
        };
      }
      if (url.includes("/issue/ABC-11?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              assignee: { accountId: "acc-be", displayName: "Morgan" },
              timetracking: { originalEstimateSeconds: 3600 },
            },
          }),
        };
      }
      return { ok: false, text: async () => "missing" };
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await syncTaskFromJira(baseTask({ issueType: "Technical Task" }), config, [
      { name: "Jordan", type: "FE" },
      { name: "Casey", type: "FE" },
      { name: "Morgan", type: "BE" },
    ]);
    expect(result.patch.feDevs).toEqual([]);
    expect(result.patch.beDevs).toEqual([]);
    expect(result.patch.beHours).toBe(0);
    expect(result.patch.feHours).toBe(3); // 2h FE + 1h BE subtask hours as Dev total
    expect(result.jira.subtasks.map((item) => item.key).sort()).toEqual(["ABC-10", "ABC-11"]);
    vi.unstubAllGlobals();
  });

  it("pulls every [BE] subtask and sums hours across assignees", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([
      { key: "ABC-10", summary: "[FE] Pricing" },
      { key: "ABC-11", summary: "[BE] Pricing — Riley" },
      { key: "ABC-13", summary: "[BE] Pricing — parker" },
      { key: "ABC-14", summary: "[BE] Pricing — extra" },
    ]);

    const config = defaultSquadJiraConfig();
    config.assigneeMap = {
      Casey: "acc-fe",
      Riley: "acc-be-1",
      parker: "acc-be-2",
      Morgan: "acc-be-3",
    };

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/issue/ABC-1?")) {
        return {
          ok: true,
          json: async () => ({ fields: { status: { name: "In Progress" } } }),
        };
      }
      if (url.includes("/issue/ABC-10?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              assignee: { accountId: "acc-fe", displayName: "Casey" },
              timetracking: { originalEstimateSeconds: 7200 },
            },
          }),
        };
      }
      if (url.includes("/issue/ABC-11?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              assignee: { accountId: "acc-be-1", displayName: "Riley" },
              timetracking: { originalEstimateSeconds: 14400 },
            },
          }),
        };
      }
      if (url.includes("/issue/ABC-13?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              assignee: { accountId: "acc-be-2", displayName: "parker" },
              timetracking: { originalEstimateSeconds: 10800 },
            },
          }),
        };
      }
      if (url.includes("/issue/ABC-14?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              assignee: { accountId: "acc-be-3", displayName: "Morgan" },
              timetracking: { originalEstimateSeconds: 3600 },
            },
          }),
        };
      }
      return { ok: false, text: async () => "missing" };
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await syncTaskFromJira(baseTask(), config, [
      { name: "Casey" },
      { name: "Riley" },
      { name: "parker" },
      { name: "Morgan" },
    ]);

    expect(result.patch.feHours).toBe(2);
    expect(result.patch.feDevs).toEqual(["Casey"]);
    expect(result.patch.beHours).toBe(8);
    expect(result.patch.beDevs).toEqual(["Riley", "parker", "Morgan"]);
    expect(result.jira.subtasks.filter((row) => row.role === "be")).toHaveLength(3);
    expect(result.warnings.some((warning) => /keeps one|extra/i.test(warning))).toBe(false);
    vi.unstubAllGlobals();
  });

  it("keeps other subtasks when one BE child fetch fails", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([
      { key: "ABC-11", summary: "[BE] Pricing — Morgan" },
      { key: "ABC-13", summary: "[BE] Pricing — parker" },
    ]);

    const config = defaultSquadJiraConfig();
    config.assigneeMap = { Morgan: "acc-be-1", parker: "acc-be-2" };

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/issue/ABC-1?")) {
        return {
          ok: true,
          json: async () => ({ fields: { status: { name: "To Do" } } }),
        };
      }
      if (url.includes("/issue/ABC-11?")) {
        return {
          ok: true,
          json: async () => ({
            fields: {
              assignee: { accountId: "acc-be-1", displayName: "Morgan" },
              timetracking: { originalEstimateSeconds: 14400 },
            },
          }),
        };
      }
      return { ok: false, text: async () => "gone" };
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await syncTaskFromJira(baseTask(), config, [{ name: "Morgan" }, { name: "parker" }]);
    expect(result.patch.beDevs).toEqual(["Morgan"]);
    expect(result.patch.beHours).toBe(4);
    expect(result.jira.subtasks).toHaveLength(1);
    expect(result.warnings.some((warning) => warning.includes("ABC-13"))).toBe(true);
    vi.unstubAllGlobals();
  });
});

describe("syncTaskFromJira parent status from subtasks", () => {
  const stubParent = (statusName: string) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/issue/ABC-1?")) {
          return { ok: true, json: async () => ({ fields: { status: { name: statusName } } }) };
        }
        return { ok: true, json: async () => ({ fields: { assignee: null, timetracking: {} } }) };
      }),
    );
  };

  it("moves the parent to In Progress when a subtask started", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([
      { key: "ABC-10", summary: "[FE] Pricing", status: "In Progress" },
      { key: "ABC-11", summary: "[BE] Pricing", status: "To Do" },
    ]);
    stubParent("To Do");

    const result = await syncTaskFromJira(baseTask(), defaultSquadJiraConfig());
    expect(result.patch.status).toBe("In Progress");
    expect(result.statusFromChildren).toEqual({ from: "To Do", to: "In Progress" });
    expect(Object.fromEntries(result.jira.subtasks.map((row) => [row.key, row.status]))).toEqual({
      "ABC-10": "In Progress",
      "ABC-11": "To Do",
    });
    vi.unstubAllGlobals();
  });

  it("keeps every sub-task without a role tag as an other sub-task (listed, not counted)", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([
      { key: "ABC-10", summary: "[FE] Pricing", status: "In Progress" },
      { key: "ABC-11", summary: "[BE] Pricing", status: "To Do" },
      { key: "ABC-13", summary: "[QC] Test cases", status: "To Do" },
      { key: "ABC-14", summary: "Design review" },
      { key: "ABC-15", summary: "[Android] Pricing", status: "To Do" },
    ]);
    stubParent("In Progress");

    const result = await syncTaskFromJira(baseTask(), defaultSquadJiraConfig());
    expect(result.jira.subtasks.map((row) => row.key)).toEqual(["ABC-10", "ABC-11", "ABC-15"]);
    expect(result.jira.otherSubtasks).toEqual([
      { key: "ABC-13", summary: "[QC] Test cases", status: "To Do" },
      { key: "ABC-14", summary: "Design review" },
    ]);
    expect(result.patch.jira?.otherSubtasks).toHaveLength(2);
    vi.unstubAllGlobals();
  });

  it("clears the other sub-tasks when Jira no longer has any", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([{ key: "ABC-10", summary: "[FE] Pricing", status: "To Do" }]);
    stubParent("To Do");

    const task = baseTask({
      jira: {
        parentIssueKey: "ABC-1",
        lastPushedAt: null,
        subtasks: [],
        otherSubtasks: [{ key: "ABC-13", summary: "Design review" }],
      },
    });
    const result = await syncTaskFromJira(task, defaultSquadJiraConfig());
    expect(result.jira.otherSubtasks).toEqual([]);
    vi.unstubAllGlobals();
  });

  it("moves the parent to Ready for Testing when every subtask is ready", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([
      { key: "ABC-10", summary: "[FE] Pricing", status: "Ready for Testing" },
      { key: "ABC-13", summary: "QA checklist", status: "Closed" },
    ]);
    stubParent("In Progress");

    const result = await syncTaskFromJira(baseTask(), defaultSquadJiraConfig());
    expect(result.patch.status).toBe("Ready for Testing");
    expect(result.statusFromChildren).toEqual({ from: "In Progress", to: "Ready for Testing" });
    vi.unstubAllGlobals();
  });

  it("keeps a parent that is further along and warns", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([
      { key: "ABC-10", summary: "[FE] Pricing", status: "In Progress" },
    ]);
    stubParent("Testing");

    const result = await syncTaskFromJira(baseTask(), defaultSquadJiraConfig());
    expect(result.patch.status).toBe("Testing");
    expect(result.statusFromChildren).toBeUndefined();
    expect(result.warnings.some((warning) => warning.includes("parent status left unchanged"))).toBe(true);
    vi.unstubAllGlobals();
  });

  it("keeps a Jira-Blocked parent Blocked even when subtasks are in progress", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([
      { key: "ABC-10", summary: "[FE] Pricing", status: "In Progress" },
    ]);
    stubParent("Blocked");

    const result = await syncTaskFromJira(baseTask({ status: "Blocked" }), defaultSquadJiraConfig());
    expect(result.patch.status).toBeUndefined();
    expect(result.statusFromChildren).toBeUndefined();
    expect(result.jira.syncedFields?.status).toBe("Blocked");
    vi.unstubAllGlobals();
  });

  it("keeps a dashboard-Blocked story Blocked when Jira still has another status, so it shows Needs push", async () => {
    mockedListParentSubtasks.mockResolvedValueOnce([
      { key: "ABC-10", summary: "[FE] Pricing", status: "In Progress" },
    ]);
    stubParent("To Do");

    const result = await syncTaskFromJira(baseTask({ status: "Blocked" }), defaultSquadJiraConfig());
    expect(result.patch.status).toBeUndefined();
    expect(result.statusFromChildren).toBeUndefined();
    expect(result.jira.syncedFields?.status).toBe("To Do");
    vi.unstubAllGlobals();
  });
});

describe("formatBulkPullSummary status from subtasks", () => {
  it("lists stories whose parent status came from subtasks", () => {
    const text = formatBulkPullSummary({
      results: [
        {
          taskId: "t1",
          storyName: "Box Trips",
          ok: true,
          statusFromChildren: { from: "To Do", to: "In Progress" },
        },
      ],
      synced: 1,
      failed: 0,
      skipped: 0,
    });
    expect(text).toContain("Parent status updated from subtasks — push to update Jira");
    expect(text).toContain("Box Trips (To Do -> In Progress)");
  });
});

describe("formatBulkPull messages", () => {
  it("explains left-out and Discoped", () => {
    expect(formatBulkPullConfirmMessage(2, 4, 1)).toContain("Pull 2 stories from Jira?");
    expect(formatBulkPullConfirmMessage(2, 4, 1)).toContain("Discoped");
    expect(formatBulkPullConfirmMessage(0, 0, 0, 3)).toContain("not on the dashboard");
  });

  it("mentions EM stories to add alongside a dashboard pull", () => {
    const message = formatBulkPullConfirmMessage(2, 2, 0, 3);
    expect(message).toContain("Pull 2 stories from Jira?");
    expect(message).toContain("Also add 3 stories not on the dashboard");
    expect(message).toContain("no sprint assigned to the EM");
  });

  it("summarizes pull results", () => {
    const summary = formatBulkPullSummary({
      synced: 1,
      failed: 1,
      skipped: 1,
      results: [
        { taskId: "a", storyName: "A", ok: true, warnings: ["No FE subtask"] },
        {
          taskId: "b",
          storyName: "B",
          ok: false,
          skipped: true,
          skipReason: "No valid Jira story link",
        },
        {
          taskId: "c",
          storyName: "C",
          ok: false,
          error: "Discoped stories are not synced from Jira",
        },
      ],
    });
    expect(summary).toContain("1 story pulled from Jira");
    expect(summary).toContain("not pulled — add a Jira link");
    expect(summary).toContain("Discoped — not pulled");
    expect(summary).toContain("Warnings:");
    expect(summary).toContain("No FE subtask");
  });
});
