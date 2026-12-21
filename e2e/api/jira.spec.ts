/**
 * Push, Pull and sub-tasks end to end (T-8) against the fake Jira (e2e/support/fakeJira.ts): the real routes and Jira
 * code run, and the fake answers in place of Jira Cloud. No real Jira is ever called.
 */
import { expect, test, type APIRequestContext } from "@playwright/test";
import { sendAs, state, story } from "../support/api";
import {
  FAKE_JIRA_FIELDS,
  FAKE_JIRA_PEOPLE,
  FAKE_JIRA_SITE_URL,
  readFakeJira,
  resetFakeJira,
  type FakeJiraSetup,
} from "../support/fakeJira";

const FAKE = state.fakeJira.baseUrl;
const [DEV_A, DEV_B] = FAKE_JIRA_PEOPLE;
const USERS = [DEV_A, DEV_B, { accountId: state.fakeJira.emAccountId, displayName: "E2E EM", emailAddress: state.emails.em }];
const PEOPLE = [
  { name: DEV_A.displayName, type: "FE" },
  { name: DEV_B.displayName, type: "BE" },
];

test.describe.configure({ mode: "serial" });

/** A Jira-linked story shaped like the ones the app sends (every people list present). */
const linked = (id: string, key: string, overrides: Record<string, unknown> = {}) => ({
  ...story(id, `E2E Jira ${key}`),
  storyLink: `${FAKE_JIRA_SITE_URL}/browse/${key}`,
  feDevs: [],
  beDevs: [],
  androidDevs: [],
  iosDevs: [],
  qcs: [],
  productManagers: [],
  tags: [],
  needsIos: false,
  androidHours: 0,
  iosHours: 0,
  integrationHours: 0,
  bufferHours: 0,
  ...overrides,
});

const call = (request: APIRequestContext, action: "push" | "pull", task: { id: string }) =>
  sendAs(request, "post", "em", `/api/tracker/stories/${encodeURIComponent(task.id)}/${action}`, {
    task,
    plannerPeople: PEOPLE,
    plannerNames: PEOPLE.map((person) => person.name),
  });

const setUp = (setup: FakeJiraSetup) => resetFakeJira(FAKE, { users: USERS, ...setup });

test("Pull reads the story, its role sub-tasks and every other sub-task from Jira", async ({ request }) => {
  await setUp({
    issues: [
      {
        key: "ABC-1",
        summary: "E2E pulled story",
        status: "In Progress",
        fields: { [FAKE_JIRA_FIELDS.developmentEstimate]: 6, [FAKE_JIRA_FIELDS.testingEstimate]: 3 },
        sprint: { id: 7, name: "E2E sprint", state: "active" },
      },
      { key: "ABC-2", parent: "ABC-1", summary: "[FE] Page", status: "In Progress", assigneeAccountId: DEV_A.accountId, estimateHours: 4 },
      { key: "ABC-3", parent: "ABC-1", summary: "[BE] Service", status: "To Do", assigneeAccountId: DEV_B.accountId, estimateHours: 2 },
      { key: "ABC-4", parent: "ABC-1", summary: "[QC] Test cases", status: "To Do" },
      { key: "ABC-5", parent: "ABC-1", summary: "Design review", status: "Done" },
    ],
  });
  const task = linked(`e2e-${state.run}-jira-pull`, "ABC-1", { status: "To Do", feHours: 0, beHours: 0 });

  const response = await call(request, "pull", task);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.patch).toMatchObject({ status: "In Progress", feHours: 4, beHours: 2, feDevs: ["Dev A"], beDevs: ["Dev B"] });
  expect(body.jira.subtasks.map((row: { key: string; role: string; status?: string }) => [row.key, row.role, row.status])).toEqual([
    ["ABC-2", "fe", "In Progress"],
    ["ABC-3", "be", "To Do"],
  ]);
  expect(body.jira.otherSubtasks).toEqual([
    { key: "ABC-4", summary: "[QC] Test cases", status: "To Do" },
    { key: "ABC-5", summary: "Design review", status: "Done" },
  ]);
});

test("Push creates a sub-task per person, writes the estimates and moves the story's status", async ({ request }) => {
  await setUp({ issues: [{ key: "ABC-10", summary: "E2E pushed story", status: "To Do" }] });
  const task = linked(`e2e-${state.run}-jira-push`, "ABC-10", {
    status: "In Progress",
    feDevs: [DEV_A.displayName],
    feHours: 5,
    beDevs: [DEV_B.displayName],
    beHours: 3,
    qcHours: 2,
  });

  const response = await call(request, "push", task);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.errors).toEqual([]);

  const fake = await readFakeJira(FAKE);
  const parent = fake.issues.find((issue) => issue.key === "ABC-10");
  expect(parent?.status).toBe("In Progress");
  expect(parent?.fields[FAKE_JIRA_FIELDS.developmentEstimate]).toBe(8);
  expect(parent?.fields[FAKE_JIRA_FIELDS.testingEstimate]).toBe(2);
  const children = fake.issues.filter((issue) => issue.parent === "ABC-10");
  expect(children.map((child) => [child.summary.slice(0, 4), child.assigneeAccountId, child.estimateSeconds]).sort()).toEqual([
    ["[BE]", DEV_B.accountId, 3 * 3600],
    ["[FE]", DEV_A.accountId, 5 * 3600],
  ]);
  expect(body.jira.subtasks.map((row: { key: string }) => row.key).sort()).toEqual(children.map((child) => child.key).sort());
});

test("Push to Production moves the open sub-tasks, tagged or not, to Done", async ({ request }) => {
  await setUp({
    issues: [
      { key: "ABC-20", summary: "E2E released story", status: "Ready for Production" },
      { key: "ABC-21", parent: "ABC-20", summary: "[FE] Page", status: "In Progress", assigneeAccountId: DEV_A.accountId, estimateHours: 4 },
      { key: "ABC-22", parent: "ABC-20", summary: "Design review", status: "In Progress" },
      { key: "ABC-23", parent: "ABC-20", summary: "Dropped idea", status: "Cancelled" },
    ],
  });
  const task = linked(`e2e-${state.run}-jira-release`, "ABC-20", {
    status: "Production",
    feDevs: [DEV_A.displayName],
    feHours: 4,
    beHours: 0,
    qcHours: 0,
    jira: {
      parentIssueKey: "ABC-20",
      lastPushedAt: null,
      subtasks: [{ key: "ABC-21", role: "fe", assigneeName: DEV_A.displayName, hours: 4, status: "In Progress" }],
      otherSubtasks: [{ key: "ABC-22", summary: "Design review", status: "In Progress" }],
    },
  });

  const response = await call(request, "push", task);
  expect(response.status()).toBe(200);
  const body = await response.json();

  const statusOf = Object.fromEntries((await readFakeJira(FAKE)).issues.map((issue) => [issue.key, issue.status]));
  expect(statusOf).toMatchObject({ "ABC-20": "Production", "ABC-21": "Done", "ABC-22": "Done", "ABC-23": "Cancelled" });
  expect(body.jira.otherSubtasks).toEqual([
    { key: "ABC-22", summary: "Design review", status: "Done" },
    { key: "ABC-23", summary: "Dropped idea", status: "Cancelled" },
  ]);
});

test("A refused status change shows Jira's reason and leaves the status alone", async ({ request }) => {
  await setUp({
    issues: [{ key: "ABC-30", summary: "E2E refused story", status: "In Progress" }],
    requiredFields: { "Ready for Review": ["customfield_10020"] },
  });
  const task = linked(`e2e-${state.run}-jira-refused`, "ABC-30", { status: "Ready for Review", feHours: 0, beHours: 0, qcHours: 0 });

  const response = await call(request, "push", task);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.statusSynced).toBe(false);
  expect(body.warnings.join(" ")).toContain("customfield_10020 is required");
  expect((await readFakeJira(FAKE)).issues.find((issue) => issue.key === "ABC-30")?.status).toBe("In Progress");
});
