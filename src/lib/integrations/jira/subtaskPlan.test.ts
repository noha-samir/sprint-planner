import { describe, expect, it } from "vitest";
import type { Task } from "@/lib/scheduler/types";
import { branchNameToPush, buildBranchName, buildParentJiraFieldPayload } from "./parentFields";
import { buildParentIssuePlan, buildSubtaskPlan, subtaskPlanAssigneeErrors, subtaskPlanWarnings, unmappedAssigneeNamesForSync } from "./subtaskPlan";
import { defaultSquadJiraConfig } from "./types";

const baseTask = (): Task => ({
  id: "task-1",
  storyName: "Pricing Engine",
  storyLink: "https://example.atlassian.net/browse/DEF-1",
  poPriority: 3,
  feDevs: ["Jordan"],
  feHours: 6,
  beDevs: ["Morgan", "parker"],
  beHours: 10,
  androidDevs: [],
  androidHours: 0,
  iosDevs: [],
  iosHours: 0,
  needsIos: false,
  integrationHours: 4,
  qcs: ["Taylor"],
  qcHours: 3,
  productManagers: [],
  bufferHours: 2,
  status: "TODO",
});

describe("buildSubtaskPlan", () => {
  it("creates one FE subtask and one BE subtask per assignee", () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = {
      Jordan: "fe-1",
      Morgan: "be-1",
      parker: "be-2",
      Taylor: "qc-1",
    };

    const plan = buildSubtaskPlan(baseTask(), config);
    expect(plan).toHaveLength(3);
    expect(plan[0]).toMatchObject({
      role: "fe",
      hours: 6,
      summary: "[FE] Pricing Engine",
    });
    expect(plan[1]).toMatchObject({
      role: "be",
      assigneeName: "Morgan",
      hours: 5,
      summary: "[BE] Pricing Engine — Morgan",
      jiraAccountId: "be-1",
    });
    expect(plan[2]).toMatchObject({
      role: "be",
      assigneeName: "parker",
      hours: 5,
      summary: "[BE] Pricing Engine — parker",
      jiraAccountId: "be-2",
    });
  });

  it("reuses existing BE keys by assignee then leftover keys", () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = { Jordan: "fe-1", Morgan: "be-1", parker: "be-2" };
    const plan = buildSubtaskPlan(baseTask(), config, {
      parentIssueKey: "DEF-1",
      lastPushedAt: null,
      subtasks: [
        { key: "DEF-90", role: "be", assigneeName: "parker", hours: 5 },
        { key: "DEF-91", role: "be", assigneeName: "Morgan", hours: 5 },
        { key: "DEF-80", role: "fe", assigneeName: "Jordan", hours: 6 },
      ],
    });
    expect(plan[0].existingKey).toBe("DEF-80");
    expect(plan[1].existingKey).toBe("DEF-91");
    expect(plan[2].existingKey).toBe("DEF-90");
  });

  it("creates an Android subtask when android assignee is present", () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = { Avery: "mo-1" };
    const plan = buildSubtaskPlan(
      { ...baseTask(), feDevs: [], beDevs: [], androidDevs: ["Avery"], androidHours: 5 },
      config,
    );
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({
      role: "android",
      hours: 5,
      summary: "[Android] Pricing Engine",
    });
  });

  it("creates an IOS subtask when needsIos and ios assignee are present", () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = { Avery: "mo-1", Linden: "ios-1" };
    const plan = buildSubtaskPlan(
      {
        ...baseTask(),
        feDevs: [],
        beDevs: [],
        androidDevs: ["Avery"],
        androidHours: 5,
        needsIos: true,
        iosDevs: ["Linden"],
        iosHours: 4,
      },
      config,
    );
    expect(plan).toHaveLength(2);
    expect(plan.map((row) => row.summary)).toEqual([
      "[Android] Pricing Engine",
      "[IOS] Pricing Engine",
    ]);
  });

  it("appends Orbit/Harbor app marker after Android/IOS role in subtask summary", () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = { Avery: "mo-1", Linden: "ios-1" };
    const plan = buildSubtaskPlan(
      {
        ...baseTask(),
        feDevs: [],
        beDevs: [],
        androidDevs: ["Avery"],
        androidHours: 5,
        needsIos: true,
        iosDevs: ["Linden"],
        iosHours: 4,
        mobileApp: "orbit",
      },
      config,
      undefined,
      [{ id: "orbit", name: "Orbit", hidden: false }],
    );
    expect(plan.map((row) => row.summary)).toEqual([
      "[Android] [Orbit app] Pricing Engine",
      "[IOS] [Orbit app] Pricing Engine",
    ]);
  });

  it("names the app from the board settings, including an added or renamed one", () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = { Avery: "mo-1" };
    const apps = [
      { id: "orbit", name: "Orbits", hidden: false },
      { id: "courier", name: "Courier", hidden: true },
    ];
    const task = { ...baseTask(), feDevs: [], beDevs: [], androidDevs: ["Avery"], androidHours: 5 };
    expect(buildSubtaskPlan({ ...task, mobileApp: "courier" }, config, undefined, apps)[0].summary).toBe(
      "[Android] [Courier app] Pricing Engine",
    );
    expect(buildSubtaskPlan({ ...task, mobileApp: "orbit" }, config, undefined, apps)[0].summary).toBe(
      "[Android] [Orbits app] Pricing Engine",
    );
  });

  it("creates a 0h subtask when an assignee is present", () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = { Jordan: "fe-1" };
    const plan = buildSubtaskPlan({ ...baseTask(), feHours: 0, beDevs: [], beHours: 0 }, config);
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ role: "fe", assigneeName: "Jordan", hours: 0 });
  });

  it("skips a role with hours but no assignee", () => {
    const config = defaultSquadJiraConfig();
    const plan = buildSubtaskPlan({ ...baseTask(), feDevs: [], beDevs: ["Morgan"] }, config);
    expect(plan).toHaveLength(1);
    expect(plan[0].role).toBe("be");
  });
});

describe("subtaskPlanWarnings and assignee errors", () => {
  it("warns for zero-hour assignees and errors for hours without a person", () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = { Jordan: "fe-1" };
    const task = {
      ...baseTask(),
      feHours: 0,
      beDevs: [],
      beHours: 8,
      androidDevs: [],
      androidHours: 3,
      iosDevs: [],
      iosHours: 0,
      needsIos: false,
    };
    const plan = buildSubtaskPlan(task, config);
    expect(subtaskPlanWarnings(plan, task)[0]).toContain("0 hours");
    expect(subtaskPlanAssigneeErrors(task)).toEqual([
      'BE has 8h on "Pricing Engine" but no assignee',
      'Android has 3h on "Pricing Engine" but no assignee',
    ]);
  });

  it("never reports missing assignees for a Technical Task (Jira assignee is the developer)", () => {
    const task = {
      ...baseTask(),
      issueType: "Technical Task",
      feDevs: [],
      feHours: 6,
      beDevs: [],
      beHours: 2,
      androidDevs: [],
      androidHours: 3,
    };
    expect(subtaskPlanAssigneeErrors(task)).toEqual([]);
  });
});

describe("branchNameToPush", () => {
  it("keeps a branch name that Jira already has", () => {
    expect(branchNameToPush("feature/pay-screen", "DEF-1")).toBe("");
  });

  it("uses the generated name when Jira's field is empty", () => {
    expect(branchNameToPush("", "DEF-1")).toBe("DEF-1");
    expect(branchNameToPush(null, "DEF-1")).toBe("DEF-1");
    expect(branchNameToPush("   ", "DEF-1")).toBe("DEF-1");
  });
});

describe("buildBranchName", () => {
  it("uses the Jira issue key", () => {
    expect(buildBranchName(baseTask())).toBe("DEF-1");
  });

  it("is empty when the story has no Jira key", () => {
    expect(buildBranchName({ ...baseTask(), storyLink: "" })).toBe("");
  });
});

describe("buildParentIssuePlan", () => {
  it("maps parent custom field values from planner row", () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = { Taylor: "qc-1", "Alex Rivera": "pm-1" };

    const parent = buildParentIssuePlan(
      { ...baseTask(), productManagers: ["Alex Rivera"] },
      config,
      16,
    );
    expect(parent).toMatchObject({
      qcEngineerName: "Taylor",
      qcJiraAccountId: "qc-1",
      developmentHours: 16,
      testingHours: 3,
      productManagerName: "Alex Rivera",
      productManagerJiraAccountId: "pm-1",
      branchName: "DEF-1",
    });
  });

  it("resolves product manager account id from assignee map", () => {
    const config = defaultSquadJiraConfig();
    config.assigneeMap = { "Alex Rivera": "pm-from-map" };

    const parent = buildParentIssuePlan(
      { ...baseTask(), productManagers: ["Alex Rivera"] },
      config,
      10,
    );
    expect(parent.productManagerJiraAccountId).toBe("pm-from-map");
  });
});

describe("buildParentJiraFieldPayload", () => {
  it("maps values onto configured Jira custom field ids", () => {
    const config = defaultSquadJiraConfig();
    config.parentStoryFields = {
      ...config.parentStoryFields,
      developmentEstimateHours: "customfield_10001",
      testingEstimateHours: "customfield_10002",
      qcEngineer: "customfield_10003",
      productManager: "customfield_10004",
      branchName: "customfield_10005",
    };

    const fields = buildParentJiraFieldPayload(config, {
      qcEngineerName: "Taylor",
      qcJiraAccountId: "qc-1",
      developmentHours: 16,
      testingHours: 3,
      productManagerName: "Alex Rivera",
      productManagerJiraAccountId: "pm-1",
      branchName: "DEF-1",
    });

    expect(fields).toEqual({
      customfield_10001: 16,
      customfield_10002: 3,
      customfield_10003: { accountId: "qc-1" },
      customfield_10004: { accountId: "pm-1" },
      customfield_10005: "DEF-1",
    });
  });
});

describe("unmappedAssigneeNamesForSync", () => {
  it("collects FE/BE/QC/PM names that lack a Jira account id", () => {
    const config = defaultSquadJiraConfig();
    config.qcEngineerFieldIsUser = true;
    config.productManagerFieldIsUser = true;
    const names = unmappedAssigneeNamesForSync(
      [
        {
          role: "fe",
          assigneeName: "Jordan",
          jiraAccountId: null,
          hours: 4,
          summary: "[FE] Pricing Engine",
        },
      ],
      {
        qcEngineerName: "Taylor",
        qcJiraAccountId: null,
        developmentHours: 10,
        testingHours: 3,
        productManagerName: "Alex Rivera",
        productManagerJiraAccountId: null,
        branchName: "DEF-1",
      },
      config,
    );
    expect(names).toEqual(["Jordan", "Taylor", "Alex Rivera"]);
  });
});
