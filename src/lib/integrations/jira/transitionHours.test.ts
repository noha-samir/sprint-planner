/** Tests for J-1: which empty hours a Push asks for, and writing typed hours plus each story's sums. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "@/lib/scheduler/types";
import { EMPTY_JIRA_HOURS_RULES, type JiraHoursRules } from "@/lib/settings/jiraHoursRules";
import { applyTransitionHours, checkTransitionHours, jiraHoursFieldIds, statusesEntered } from "./transitionHours";
import { defaultSquadJiraConfig } from "./types";
import { jiraFetch } from "./client";
import { searchJqlIssues } from "./jiraSearch";

vi.mock("@/lib/settings/boardSettingsStore", async () => {
  const { BOARD_SETTINGS_DEFAULTS } = await import("@/lib/settings/boardSettings");
  return { readBoardSettings: vi.fn(async () => BOARD_SETTINGS_DEFAULTS) };
});
vi.mock("@/lib/authz/sessionJiraCredentials", () => ({
  requireJiraApiCredentials: vi.fn(async () => credentials),
}));
vi.mock("./client", async () => ({
  ...(await vi.importActual<typeof import("./client")>("./client")),
  jiraFetch: vi.fn(),
}));
vi.mock("./jiraSearch", async () => ({
  ...(await vi.importActual<typeof import("./jiraSearch")>("./jiraSearch")),
  searchJqlIssues: vi.fn(),
}));

const credentials = { siteUrl: "https://example.atlassian.net", email: "dev-a@example.com", apiToken: "x" };
const IDS = { devEstimate: "customfield_1", testEstimate: "customfield_2", devActual: "customfield_11", testActual: "customfield_12", review: "customfield_13" };

const squadConfig = () => {
  const config = defaultSquadJiraConfig();
  config.parentStoryFields = { ...config.parentStoryFields, developmentEstimateHours: IDS.devEstimate, testingEstimateHours: IDS.testEstimate };
  return config;
};

/** The owner's example rules: each field and the statuses that need it. */
const RULES: JiraHoursRules = {
  fieldIds: { developmentActual: IDS.devActual, testingActual: IDS.testActual, reviewTime: IDS.review },
  neededFor: {
    developmentEstimate: ["Production", "Done"],
    testingEstimate: ["Production", "Done"],
    developmentActual: ["Ready for Review", "Production", "Done"],
    testingActual: ["Staging", "Production", "Done"],
    reviewTime: ["Ready for Testing", "Production", "Done"],
  },
  reviewEstimatePercent: 10,
};

const task = (patch: Partial<Task> = {}): Task => ({
  id: "t1",
  storyName: "Checkout",
  storyLink: "https://example.atlassian.net/browse/ABC-1",
  poPriority: null,
  feDevs: ["Dev A"],
  feHours: 4,
  beDevs: [],
  beHours: 0,
  androidDevs: [],
  androidHours: 0,
  iosDevs: [],
  iosHours: 0,
  needsIos: false,
  integrationHours: 0,
  qcs: ["Tester D"],
  qcHours: 2,
  bufferHours: 0,
  status: "Ready for Testing",
  ...patch,
});

type Issue = { key: string; summary: string; status: string; fields?: Record<string, unknown> };
let story: Issue;
let subtasks: Issue[];
const puts: Array<{ key: string; fields: Record<string, unknown> }> = [];
let refusePutFor = new Set<string>();

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  vi.clearAllMocks();
  puts.length = 0;
  refusePutFor = new Set();
  story = { key: "ABC-1", summary: "Checkout", status: "In Progress", fields: {} };
  subtasks = [
    { key: "ABC-2", summary: "[FE] Checkout", status: "In Progress", fields: {} },
    { key: "ABC-3", summary: "[QC] Checkout", status: "In Progress", fields: { [IDS.review]: 1 } },
  ];
  vi.mocked(jiraFetch).mockImplementation(async (_credentials, path, init) => {
    const key = decodeURIComponent(path.split("/")[2].split("?")[0]);
    if (init?.method === "PUT") {
      const fields = (JSON.parse(String(init.body)) as { fields: Record<string, unknown> }).fields;
      puts.push({ key, fields });
      if (refusePutFor.has(key)) return jsonResponse({ errors: { [Object.keys(fields)[0]]: "Field cannot be set." } }, 400);
      const issue = key === story.key ? story : subtasks.find((row) => row.key === key);
      Object.assign(issue!.fields!, fields);
      return new Response(null, { status: 204 });
    }
    return jsonResponse({ key, fields: { summary: story.summary, status: { name: story.status }, ...story.fields } });
  });
  vi.mocked(searchJqlIssues).mockImplementation(async () =>
    subtasks.map((row) => ({ key: row.key, fields: { summary: row.summary, status: { name: row.status }, ...row.fields } })),
  );
});

describe("jiraHoursFieldIds", () => {
  it("uses the squad's own actual field ids, and the older shared id only where the squad has none", () => {
    const config = squadConfig();
    config.parentStoryFields = { ...config.parentStoryFields, developmentActualHours: " customfield_31 ", reviewTimeHours: "customfield_33" };
    expect(jiraHoursFieldIds(RULES, config)).toEqual({
      developmentEstimate: IDS.devEstimate,
      testingEstimate: IDS.testEstimate,
      developmentActual: "customfield_31",
      testingActual: IDS.testActual,
      reviewTime: "customfield_33",
    });
    expect(jiraHoursFieldIds(EMPTY_JIRA_HOURS_RULES, squadConfig())).toMatchObject({ developmentActual: "", testingActual: "", reviewTime: "" });
  });
});

describe("statusesEntered", () => {
  const ruleStatuses = ["Ready for Review", "Ready for Testing", "Staging", "Production", "Done"];

  it("is empty when the issue is already there", () => {
    expect(statusesEntered("Testing", "testing", ruleStatuses)).toEqual([]);
  });

  it("lists the target and the rule statuses passed on the way forward", () => {
    expect(statusesEntered("In Progress", "Testing", ruleStatuses)).toEqual(["Ready for Review", "Ready for Testing"]);
    expect(statusesEntered("Testing", "Production", ruleStatuses)).toEqual(["Staging", "Production"]);
  });

  it("lists only the target when going back or from an unranked status", () => {
    expect(statusesEntered("Staging", "Ready for Review", ruleStatuses)).toEqual(["Ready for Review"]);
    expect(statusesEntered("Blocked", "Ready for Testing", ruleStatuses)).toEqual(["Ready for Testing"]);
  });
});

describe("checkTransitionHours", () => {
  it("asks nothing without rules or a Jira link", async () => {
    expect(await checkTransitionHours(task(), squadConfig(), EMPTY_JIRA_HOURS_RULES)).toBeNull();
    expect(await checkTransitionHours(task({ storyLink: "" }), squadConfig(), RULES)).toBeNull();
    expect(jiraFetch).not.toHaveBeenCalled();
  });

  it("asks each sub-task for the summed fields the move needs, skipping values Jira has", async () => {
    // In Progress → Ready for Testing passes Ready for Review: Development Actual and Review Time.
    const result = await checkTransitionHours(task(), squadConfig(), RULES);
    expect(result).toEqual({
      taskId: "t1",
      parentKey: "ABC-1",
      summedOnStory: ["developmentActual", "reviewTime"],
      asks: [
        { issueKey: "ABC-2", issueLabel: "[FE] Checkout", field: "developmentActual" },
        { issueKey: "ABC-3", issueLabel: "[QC] Checkout", field: "developmentActual" },
        { issueKey: "ABC-2", issueLabel: "[FE] Checkout", field: "reviewTime" },
      ],
    });
  });

  it("asks the story itself when it has no sub-tasks", async () => {
    subtasks = [];
    const result = await checkTransitionHours(task({ status: "Ready for Review" }), squadConfig(), RULES);
    expect(result?.asks).toEqual([{ issueKey: "ABC-1", issueLabel: "Story", field: "developmentActual" }]);
    expect(result?.summedOnStory).toEqual([]);
  });

  it("is null when every needed value is already in Jira", async () => {
    subtasks.forEach((row) => Object.assign(row.fields!, { [IDS.devActual]: 2, [IDS.review]: 1 }));
    expect(await checkTransitionHours(task(), squadConfig(), RULES)).toBeNull();
  });

  it("on Production also asks what each open sub-task needs for Done, except estimates Push writes", async () => {
    story.status = "UAT";
    subtasks.push({ key: "ABC-4", summary: "Spike", status: "Cancelled", fields: {} });
    const everythingButOneField = { [IDS.devActual]: 1, [IDS.testActual]: 1, [IDS.review]: 1, [IDS.testEstimate]: 1 };
    subtasks.forEach((row) => Object.assign(row.fields!, everythingButOneField));
    const result = await checkTransitionHours(task({ status: "Production" }), squadConfig(), RULES);
    // [FE] gets its Development Estimate from Push; [QC] (no dev role) is asked; Cancelled stays as it is.
    expect(result?.asks).toEqual([{ issueKey: "ABC-3", issueLabel: "[QC] Checkout", field: "developmentEstimate" }]);
  });
});

describe("applyTransitionHours", () => {
  it("writes the typed hours, then the story's sums", async () => {
    const result = await applyTransitionHours(
      credentials,
      "ABC-1",
      { "ABC-2": { developmentActual: 3, reviewTime: 0.5 }, "ABC-3": { developmentActual: 1.25 } },
      RULES,
      squadConfig(),
    );
    expect(result).toEqual({ pendingByIssue: {}, warnings: [] });
    expect(puts).toEqual([
      { key: "ABC-2", fields: { [IDS.devActual]: 3, [IDS.review]: 0.5 } },
      { key: "ABC-3", fields: { [IDS.devActual]: 1.25 } },
      { key: "ABC-1", fields: { [IDS.devActual]: 4.25, [IDS.review]: 1.5 } },
    ]);
  });

  it("leaves the story alone when its sums already match", async () => {
    story.fields = { [IDS.review]: 1 };
    await applyTransitionHours(credentials, "ABC-1", {}, RULES, squadConfig());
    expect(puts).toEqual([]);
  });

  it("keeps hours Jira won't take as an edit for the status change, and counts them in the sum", async () => {
    refusePutFor = new Set(["ABC-2"]);
    const result = await applyTransitionHours(credentials, "ABC-1", { "ABC-2": { reviewTime: 2 } }, RULES, squadConfig());
    expect(result.pendingByIssue).toEqual({ "ABC-2": { [IDS.review]: 2 } });
    expect(puts.at(-1)).toEqual({ key: "ABC-1", fields: { [IDS.review]: 3 } });
  });

  it("does nothing when no field ids are set and nothing was typed", async () => {
    const result = await applyTransitionHours(credentials, "ABC-1", {}, EMPTY_JIRA_HOURS_RULES, squadConfig());
    expect(result).toEqual({ pendingByIssue: {}, warnings: [] });
    expect(jiraFetch).not.toHaveBeenCalled();
  });
});
