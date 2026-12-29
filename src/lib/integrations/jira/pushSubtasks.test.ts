import { describe, expect, it, vi } from "vitest";
import type { Task } from "@/lib/scheduler/types";
import {
  formatBulkSyncConfirmMessage,
  formatBulkSyncSummary,
  refuseOtherSquadStory,
  syncTaskToJira,
} from "./pushSubtasks";
import { fetchIssueFields } from "./pull/issueFields";
import { buildJiraSyncedFields } from "./syncedFields";
import { defaultSquadJiraConfig } from "./types";

vi.mock("@/lib/settings/boardSettingsStore", async () => {
  const { BOARD_SETTINGS_DEFAULTS } = await import("@/lib/settings/boardSettings");
  return { readBoardSettings: vi.fn(async () => BOARD_SETTINGS_DEFAULTS) };
});
vi.mock("@/lib/authz/sessionJiraCredentials", () => ({
  requireJiraApiCredentials: async () => ({ siteUrl: "https://test.atlassian.net", email: "a@b.co", apiToken: "x" }),
}));

vi.mock("./client", () => ({
  createJiraSubtask: vi.fn(async () => "XYZ-NEW"),
  getJiraIssueFieldValue: vi.fn(async () => null),
  updateJiraSubtask: vi.fn(async () => undefined),
  updateJiraParentIssue: vi.fn(async () => undefined),
  JiraApiError: class JiraApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
}));

vi.mock("./discoverSubtasks", async () => ({
  otherSubtasksFromChildren: (await vi.importActual<typeof import("./discoverSubtasks")>("./discoverSubtasks"))
    .otherSubtasksFromChildren,
  listParentSubtasks: vi.fn(async () => []),
  listParentSubtasksFromIssue: vi.fn(async () => [
    { key: "XYZ-NEW", summary: "[FE] Pricing Engine", status: "Ready for Development" },
  ]),
  matchAllRoleSubtasksFromSummaries: vi.fn(() => ({ fe: [], be: [], android: [], ios: [] })),
  mergeDiscoveredIntoJiraMeta: vi.fn((_parent: string, _task: unknown, jiraMeta: unknown) => ({
    parentIssueKey: "XYZ-1",
    lastPushedAt: null,
    subtasks: (jiraMeta as { subtasks?: [] })?.subtasks ?? [],
  })),
}));

vi.mock("./userSearch", async () => {
  const actual = await vi.importActual<typeof import("./userSearch")>("./userSearch");
  return {
    ...actual,
    warningsForUnmappedPlannerNames: vi.fn(async (_credentials: unknown, names: string[]) =>
      names.map((name) => `No Jira account found for "${name}"`),
    ),
  };
});

vi.mock("./pull/issueFields", () => ({
  fetchIssueFields: vi.fn(async () => ({})),
}));

vi.mock("./syncIssueStatus", () => ({
  pushPlannerStatusToJira: vi.fn(async () => ({
    changed: false,
    fromStatus: "To Do",
    toStatus: "To Do",
  })),
}));

vi.mock("./pushCheck", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./pushCheck")>()),
  readSubtasksForCheck: vi.fn(async () => []),
}));

vi.mock("./projectStatuses", () => ({ readIssueTypeStatuses: vi.fn(async () => null) }));

const baseTask = (overrides: Partial<Task> = {}): Task => ({
  id: "task-1",
  storyName: "Pricing Engine",
  storyLink: "https://example.atlassian.net/browse/XYZ-1",
  poPriority: null,
  feDevs: ["Jordan"],
  feHours: 4,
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

describe("refuseOtherSquadStory", () => {
  const credentials = { siteUrl: "https://test.atlassian.net", email: "a@b.co", apiToken: "x" };
  const squad = { subtaskSquadFieldId: "customfield_100", subtaskSquadOptionId: "5" };

  it("refuses a story Jira gives to another squad, naming that squad", async () => {
    vi.mocked(fetchIssueFields).mockResolvedValueOnce({ customfield_100: { id: "7", value: "Squad B" } });
    await expect(refuseOtherSquadStory(credentials, squad, "ABC-1")).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining("ABC-1 belongs to Squad B in Jira"),
    });
  });

  it("lets this squad's stories and stories with no Squad value through", async () => {
    vi.mocked(fetchIssueFields).mockResolvedValueOnce({ customfield_100: { id: "5", value: "Squad A" } });
    await expect(refuseOtherSquadStory(credentials, squad, "ABC-1")).resolves.toBeUndefined();
    vi.mocked(fetchIssueFields).mockResolvedValueOnce({});
    await expect(refuseOtherSquadStory(credentials, squad, "ABC-1")).resolves.toBeUndefined();
  });

  it("does not read Jira when the squad has no Squad field set up", async () => {
    vi.mocked(fetchIssueFields).mockClear();
    await refuseOtherSquadStory(credentials, { subtaskSquadFieldId: "", subtaskSquadOptionId: "5" }, "ABC-1");
    expect(fetchIssueFields).not.toHaveBeenCalled();
  });
});

describe("syncTaskToJira", () => {
  it("syncs zero-hour assignee and reports hours-without-assignee errors", async () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = { Jordan: "acc-1" };
    const { createJiraSubtask } = await import("./client");
    const result = await syncTaskToJira(
      baseTask({
        id: "zero-fe",
        storyName: "Zero FE",
        feDevs: ["Jordan"],
        feHours: 0,
        beDevs: [],
        beHours: 5,
        androidDevs: [],
        androidHours: 0,
        iosDevs: [],
        iosHours: 0,
        needsIos: false,
        qcHours: 0,
      }),
      config,
    );
    expect(result.warnings[0]).toContain("0 hours");
    expect(result.errors).toEqual(['BE has 5h on "Zero FE" but no assignee']);
    expect(createJiraSubtask).toHaveBeenCalled();
  });

  it("pushes a Technical Task's Dev hours without missing-assignee errors", async () => {
    const config = defaultSquadJiraConfig();
    config.parentStoryFields.developmentEstimateHours = "customfield_dev";
    config.parentStoryFields.testingEstimateHours = "customfield_test";
    const { updateJiraParentIssue } = await import("./client");
    vi.mocked(updateJiraParentIssue).mockClear();
    const result = await syncTaskToJira(
      baseTask({
        id: "tech",
        storyName: "Stop Redis errors",
        issueType: "Technical Task",
        feDevs: [],
        feHours: 6,
        qcHours: 0,
      }),
      config,
    );
    expect(result.errors).toEqual([]);
    expect(vi.mocked(updateJiraParentIssue).mock.calls[0]?.[2]).toMatchObject({ customfield_dev: 6 });
  });

  it("leaves a branch name that Jira already has and fills one that is empty", async () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = { Jordan: "acc-1" };
    config.parentStoryFields.branchName = "customfield_branch";
    const { getJiraIssueFieldValue, updateJiraParentIssue } = await import("./client");
    vi.mocked(getJiraIssueFieldValue).mockResolvedValueOnce("feature/pay");
    vi.mocked(updateJiraParentIssue).mockClear();
    await syncTaskToJira(baseTask({ id: "kept" }), config);
    const keptFields = vi.mocked(updateJiraParentIssue).mock.calls[0]?.[2] ?? {};
    expect(keptFields).not.toHaveProperty("customfield_branch");

    vi.mocked(getJiraIssueFieldValue).mockResolvedValueOnce("");
    vi.mocked(updateJiraParentIssue).mockClear();
    await syncTaskToJira(baseTask({ id: "filled", storyName: "Pricing Engine" }), config);
    expect(vi.mocked(updateJiraParentIssue).mock.calls[0]?.[2]).toMatchObject({
      customfield_branch: "XYZ-1",
    });
  });

  it("reads the status of subtasks created in this push instead of leaving it unknown", async () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = { Jordan: "acc-1" };
    const { listParentSubtasksFromIssue } = await import("./discoverSubtasks");
    vi.mocked(listParentSubtasksFromIssue).mockClear();
    const result = await syncTaskToJira(baseTask(), config);
    expect(listParentSubtasksFromIssue).toHaveBeenCalledTimes(1);
    expect(result.jira.subtasks).toEqual([
      expect.objectContaining({ key: "XYZ-NEW", role: "fe", status: "Ready for Development" }),
    ]);
  });

  it("does not re-read subtasks when nothing was created", async () => {
    const config = defaultSquadJiraConfig();
    const { listParentSubtasksFromIssue } = await import("./discoverSubtasks");
    vi.mocked(listParentSubtasksFromIssue).mockClear();
    await syncTaskToJira(baseTask({ feDevs: [], feHours: 0 }), config);
    expect(listParentSubtasksFromIssue).not.toHaveBeenCalled();
  });

  it("warns and keeps the status unknown when the new subtasks cannot be read", async () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = { Jordan: "acc-1" };
    const { listParentSubtasksFromIssue } = await import("./discoverSubtasks");
    vi.mocked(listParentSubtasksFromIssue).mockRejectedValueOnce(new Error("boom"));
    const result = await syncTaskToJira(baseTask(), config);
    expect(result.jira.subtasks[0]?.status).toBeUndefined();
    expect(result.warnings).toContain("Could not read the status of new subtasks on XYZ-1 — pull from Jira to refresh.");
    expect(result.errors).toEqual([]);
  });

  it("pushes a status edited in the planner even when the subtasks are further along", async () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = { Jordan: "acc-1" };
    const { listParentSubtasks } = await import("./discoverSubtasks");
    const { pushPlannerStatusToJira } = await import("./syncIssueStatus");
    vi.mocked(listParentSubtasks).mockResolvedValueOnce([
      { key: "XYZ-2", summary: "[BE] Pricing Engine", status: "In Progress" },
    ]);
    vi.mocked(pushPlannerStatusToJira).mockClear();
    const task = baseTask({ status: "Ready for Development" });
    task.jira = {
      parentIssueKey: "XYZ-1",
      lastPushedAt: null,
      subtasks: [],
      syncedFields: { ...buildJiraSyncedFields(task), status: "In Progress" },
    };
    const result = await syncTaskToJira(task, config);
    expect(result.statusFromChildren).toBeUndefined();
    expect(vi.mocked(pushPlannerStatusToJira).mock.calls[0]?.[2]).toBe("Ready for Development");
  });

  it("moves open subtasks to Done when the story is pushed as Production", async () => {
    const config = defaultSquadJiraConfig();
    const { listParentSubtasks } = await import("./discoverSubtasks");
    const { pushPlannerStatusToJira } = await import("./syncIssueStatus");
    vi.mocked(listParentSubtasks).mockResolvedValueOnce([
      { key: "XYZ-FE", summary: "[FE] Pricing Engine", status: "In Progress" },
      { key: "XYZ-QA", summary: "QA checklist", status: "Done" },
      { key: "XYZ-X", summary: "Dropped", status: "Cancelled" },
    ]);
    const { readSubtasksForCheck } = await import("./pushCheck");
    vi.mocked(readSubtasksForCheck).mockResolvedValueOnce([
      { key: "XYZ-FE", summary: "[FE] Pricing Engine", status: "In Progress", issueType: "Sub-task" },
      { key: "XYZ-QA", summary: "QA checklist", status: "Done", issueType: "Sub-task" },
      { key: "XYZ-X", summary: "Dropped", status: "Cancelled", issueType: "Sub-task" },
    ]);
    vi.mocked(pushPlannerStatusToJira).mockClear();
    vi.mocked(pushPlannerStatusToJira)
      .mockResolvedValueOnce({ changed: true, fromStatus: "In Progress", toStatus: "Production" })
      .mockResolvedValueOnce({ changed: true, fromStatus: "In Progress", toStatus: "Done" });
    const task = baseTask({ status: "Production", feDevs: [], feHours: 0 });
    task.jira = {
      parentIssueKey: "XYZ-1",
      lastPushedAt: null,
      subtasks: [
        { key: "XYZ-FE", role: "fe", assigneeName: "Jordan", hours: 4, status: "In Progress" },
        { key: "XYZ-QA", role: "be", assigneeName: "Quinn", hours: 1, status: "Done" },
        { key: "XYZ-X", role: "fe", assigneeName: "Quinn", hours: 1, status: "Cancelled" },
      ],
    };

    const result = await syncTaskToJira(task, config);

    const targets = vi.mocked(pushPlannerStatusToJira).mock.calls.map((call) => [call[1], call[2]]);
    expect(targets).toEqual([
      ["XYZ-1", "Production"],
      ["XYZ-FE", "Done"],
    ]);
    expect(result.jira.subtasks.find((row) => row.key === "XYZ-FE")?.status).toBe("Done");
    expect(result.jira.subtasks.find((row) => row.key === "XYZ-X")?.status).toBe("Cancelled");
    // Untagged children already kept as role rows are not listed twice.
    expect(result.jira.otherSubtasks).toEqual([]);
  });

  it("keeps other sub-tasks (no role tag) listed, with Done after a Production push", async () => {
    const config = defaultSquadJiraConfig();
    const { listParentSubtasks } = await import("./discoverSubtasks");
    const { pushPlannerStatusToJira } = await import("./syncIssueStatus");
    vi.mocked(listParentSubtasks).mockResolvedValueOnce([
      { key: "XYZ-FE", summary: "[FE] Pricing Engine", status: "In Progress" },
      { key: "XYZ-DR", summary: "Design review", status: "In Progress" },
    ]);
    const { readSubtasksForCheck } = await import("./pushCheck");
    vi.mocked(readSubtasksForCheck).mockResolvedValueOnce([
      { key: "XYZ-FE", summary: "[FE] Pricing Engine", status: "In Progress", issueType: "Sub-task" },
      { key: "XYZ-DR", summary: "Design review", status: "In Progress", issueType: "Sub-task" },
    ]);
    vi.mocked(pushPlannerStatusToJira).mockClear();
    vi.mocked(pushPlannerStatusToJira)
      .mockResolvedValueOnce({ changed: true, fromStatus: "In Progress", toStatus: "Production" })
      .mockResolvedValueOnce({ changed: true, fromStatus: "In Progress", toStatus: "Done" })
      .mockResolvedValueOnce({ changed: true, fromStatus: "In Progress", toStatus: "Done" });
    const task = baseTask({ status: "Production", feDevs: [], feHours: 0 });
    task.jira = {
      parentIssueKey: "XYZ-1",
      lastPushedAt: null,
      subtasks: [{ key: "XYZ-FE", role: "fe", assigneeName: "Jordan", hours: 4, status: "In Progress" }],
      otherSubtasks: [{ key: "XYZ-DR", summary: "Design review", status: "In Progress" }],
    };

    const result = await syncTaskToJira(task, config);

    expect(result.jira.subtasks.map((row) => row.key)).toEqual(["XYZ-FE"]);
    expect(result.jira.otherSubtasks).toEqual([{ key: "XYZ-DR", summary: "Design review", status: "Done" }]);
  });

  it("ends sub-tasks at Production when their workflow has no Done, and closes them for a Closed story", async () => {
    const config = defaultSquadJiraConfig();
    const { pushPlannerStatusToJira } = await import("./syncIssueStatus");
    const { readSubtasksForCheck } = await import("./pushCheck");
    const { readIssueTypeStatuses } = await import("./projectStatuses");
    const { listParentSubtasks } = await import("./discoverSubtasks");
    const child = { key: "XYZ-FE", summary: "[FE] Pricing Engine", status: "Ready for Testing" };
    vi.mocked(listParentSubtasks).mockResolvedValueOnce([child]).mockResolvedValueOnce([child]);
    const open = [{ key: "XYZ-FE", summary: "[FE] Pricing Engine", status: "Ready for Testing", issueType: "Sub-task" }];
    const task = baseTask({ status: "Production", feDevs: [], feHours: 0 });
    task.jira = {
      parentIssueKey: "XYZ-1",
      lastPushedAt: null,
      subtasks: [{ key: "XYZ-FE", role: "fe", assigneeName: "Jordan", hours: 4, status: "Ready for Testing" }],
    };

    vi.mocked(readSubtasksForCheck).mockResolvedValueOnce(open);
    vi.mocked(readIssueTypeStatuses).mockResolvedValueOnce(
      new Map([["sub-task", new Set(["to do", "ready for testing", "production", "closed"])]]),
    );
    vi.mocked(pushPlannerStatusToJira).mockClear();
    vi.mocked(pushPlannerStatusToJira)
      .mockResolvedValueOnce({ changed: true, fromStatus: "Testing", toStatus: "Production" })
      .mockResolvedValueOnce({ changed: true, fromStatus: "Ready for Testing", toStatus: "Production" });
    const released = await syncTaskToJira(task, config);
    expect(vi.mocked(pushPlannerStatusToJira).mock.calls.map((call) => [call[1], call[2]])).toEqual([
      ["XYZ-1", "Production"],
      ["XYZ-FE", "Production"],
    ]);
    expect(released.jira.subtasks[0]?.status).toBe("Production");

    vi.mocked(readSubtasksForCheck).mockResolvedValueOnce(open);
    vi.mocked(pushPlannerStatusToJira).mockClear();
    vi.mocked(pushPlannerStatusToJira)
      .mockResolvedValueOnce({ changed: true, fromStatus: "Testing", toStatus: "Closed" })
      .mockResolvedValueOnce({ changed: true, fromStatus: "Ready for Testing", toStatus: "Closed" });
    const closed = await syncTaskToJira({ ...task, status: "Closed" }, config);
    expect(vi.mocked(pushPlannerStatusToJira).mock.calls.map((call) => [call[1], call[2]])).toEqual([
      ["XYZ-1", "Closed"],
      ["XYZ-FE", "Closed"],
    ]);
    expect(closed.jira.subtasks[0]?.status).toBe("Closed");
  });

  it("still moves an unedited status forward from the subtasks", async () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = { Jordan: "acc-1" };
    const { listParentSubtasks } = await import("./discoverSubtasks");
    const { pushPlannerStatusToJira } = await import("./syncIssueStatus");
    vi.mocked(listParentSubtasks).mockResolvedValueOnce([
      { key: "XYZ-2", summary: "[BE] Pricing Engine", status: "In Progress" },
    ]);
    vi.mocked(pushPlannerStatusToJira).mockClear();
    const task = baseTask({ status: "To Do" });
    task.jira = { parentIssueKey: "XYZ-1", lastPushedAt: null, subtasks: [], syncedFields: buildJiraSyncedFields(task) };
    const result = await syncTaskToJira(task, config);
    expect(result.statusFromChildren).toEqual({ from: "To Do", to: "In Progress" });
    expect(vi.mocked(pushPlannerStatusToJira).mock.calls[0]?.[2]).toBe("In Progress");
  });

  it("formatBulkSyncSummary uses plain language for not synced vs failed", () => {
    const summary = formatBulkSyncSummary({
      synced: 14,
      failed: 0,
      skipped: 1,
      results: [
        {
          taskId: "t1",
          storyName: "Counter Desk pickup",
          ok: false,
          skipped: true,
          skipReason: "No valid Jira story link",
        },
        { taskId: "t2", storyName: "Story C", ok: true },
      ],
    });
    expect(summary).toContain("14 stories synced to Jira.");
    expect(summary).not.toContain("skipped");
    expect(summary).not.toContain("0 failed");
    expect(summary).toContain("1 story not synced — add a Jira link");
    expect(summary).toContain("— Counter Desk pickup");
  });

  it("formatBulkSyncSummary separates failed from not synced", () => {
    const summary = formatBulkSyncSummary({
      synced: 1,
      failed: 1,
      skipped: 1,
      results: [
        {
          taskId: "t1",
          storyName: "Story A",
          ok: false,
          skipped: true,
          skipReason: "No valid Jira story link",
        },
        {
          taskId: "t3",
          storyName: "Story C",
          ok: false,
          error: "Permission denied",
        },
        { taskId: "t4", storyName: "Story D", ok: true },
      ],
    });
    expect(summary).toContain("not synced — add a Jira link");
    expect(summary).toContain("Errors:");
    expect(summary).toContain("• Permission denied");
    expect(summary).toContain("— Story C");
  });

  it("formatBulkSyncConfirmMessage explains left-out stories", () => {
    expect(formatBulkSyncConfirmMessage(14, 15)).toContain("14 stories");
    expect(formatBulkSyncConfirmMessage(14, 15)).toContain("Development estimate");
    expect(formatBulkSyncConfirmMessage(14, 15)).toContain("Testing estimate");
    expect(formatBulkSyncConfirmMessage(14, 15)).toContain("1 story skipped");
    expect(formatBulkSyncConfirmMessage(14, 15)).toContain("not an error");
  });

  it("formatBulkSyncConfirmMessage lists left-out story names", () => {
    const message = formatBulkSyncConfirmMessage(2, 4, 0, [
      { name: "Box Trips permissions", reason: "no_link" },
      { name: "Unlinked draft", reason: "no_link" },
    ]);
    expect(message).toContain("2 stories skipped");
    expect(message).toContain("• Box Trips permissions — no Jira link");
    expect(message).toContain("• Unlinked draft — no Jira link");
  });

  it("formatBulkSyncConfirmMessage calls out Discoped as errors", () => {
    const message = formatBulkSyncConfirmMessage(13, 15, 1);
    expect(message).toContain("13 stories");
    expect(message).toContain("1 story skipped");
    expect(message).toContain("1 story Discoped — not synced to Jira (reported as errors)");
  });
});