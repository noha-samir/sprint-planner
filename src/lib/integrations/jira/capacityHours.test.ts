/** Open-sprint Jira hours for the Capacity page: the search and the per-person totals. */
import { describe, expect, it } from "vitest";
import { buildCapacityIssueJql, isCountedCapacityStatus, sumOpenSprintHours, type CapacityFieldIds } from "./capacityHours";
import type { SearchJqlIssue } from "./jiraSearch";

const config = {
  projectKey: "abc",
  subtaskSquadFieldId: "customfield_10050",
  subtaskSquadOptionId: "321",
};

const ids: CapacityFieldIds = { development: "cf_dev", testing: "cf_test", qcEngineer: "cf_qc", qcEngineerIsUser: true };

type IssueInput = {
  type?: string;
  subtask?: boolean;
  status?: string;
  parent?: string;
  assignee?: string | null;
  qc?: string | null;
  development?: unknown;
  testing?: unknown;
  originalSeconds?: number;
};

const issue = (key: string, input: IssueInput): SearchJqlIssue =>
  ({
    key,
    fields: {
      issuetype: { name: input.type ?? (input.subtask ? "Sub-task" : "Story"), subtask: Boolean(input.subtask) },
      status: { name: input.status ?? "In Progress" },
      parent: input.parent ? { key: input.parent } : null,
      assignee: input.assignee ? { accountId: input.assignee } : null,
      timeoriginalestimate: input.originalSeconds ?? null,
      cf_qc: input.qc ? { accountId: input.qc } : null,
      ...(input.development !== undefined ? { cf_dev: input.development } : {}),
      ...(input.testing !== undefined ? { cf_test: input.testing } : {}),
    },
  }) as unknown as SearchJqlIssue;

describe("buildCapacityIssueJql", () => {
  it("searches every squad issue in the open sprint except epics", () => {
    expect(buildCapacityIssueJql(config)).toBe(
      'project = "ABC" AND sprint in openSprints() AND issuetype != Epic AND cf[10050] = "321"',
    );
  });

  it("reads only the squad's current sprint when it is known", () => {
    expect(buildCapacityIssueJql(config, 42)).toBe('project = "ABC" AND sprint = 42 AND issuetype != Epic AND cf[10050] = "321"');
    expect(buildCapacityIssueJql(config, null)).toContain("sprint in openSprints()");
  });

  it("is null without a project or Squad field", () => {
    expect(buildCapacityIssueJql({ ...config, projectKey: "" })).toBeNull();
    expect(buildCapacityIssueJql({ ...config, subtaskSquadOptionId: " " })).toBeNull();
  });
});

describe("isCountedCapacityStatus", () => {
  it("counts the open and delivered statuses, ignoring case and spaces", () => {
    for (const status of ["To Do", "todo", "READY FOR DEVELOPMENT", "In Review", "Initial Review", "UAT", "Production"]) {
      expect(isCountedCapacityStatus(status), status).toBe(true);
    }
    for (const status of ["Done", "Discoped", "Blocked", "In Design", "", null]) {
      expect(isCountedCapacityStatus(status), String(status)).toBe(false);
    }
  });
});

describe("sumOpenSprintHours", () => {
  it("gives development hours to the assignee and testing hours to the QC engineer, on any issue type", () => {
    const result = sumOpenSprintHours(
      [
        issue("ABC-1", { type: "Story", assignee: "dev-1", qc: "qc-1", development: 6, testing: 3 }),
        issue("ABC-2", { type: "Technical Task", assignee: "dev-2", originalSeconds: 9000 }),
        issue("ABC-3", { type: "Spike", assignee: "dev-1", development: "2" }),
        // An automation task assigned to a tester: its development hours are the tester's, and so are its testing hours.
        issue("ABC-4", { type: "Task", assignee: "qc-1", qc: "qc-1", development: 4, testing: 1 }),
      ],
      ids,
    );
    expect(result).toEqual({
      hoursByAccount: { "dev-1": 8, "dev-2": 2.5, "qc-1": 8 },
      unassignedHours: 0,
      subtaskCount: 4,
      storyKeys: { development: ["ABC-1", "ABC-2", "ABC-3", "ABC-4"], testing: ["ABC-1", "ABC-4"] },
    });
  });

  it("counts a parent through its sub-tasks, so nothing is counted twice", () => {
    const result = sumOpenSprintHours(
      [
        issue("ABC-10", { assignee: "dev-1", qc: "qc-1", development: 10, testing: 4 }),
        issue("ABC-11", { subtask: true, parent: "ABC-10", assignee: "dev-1", originalSeconds: 3 * 3600 }),
        issue("ABC-12", { subtask: true, parent: "ABC-10", assignee: "dev-2", development: 5 }),
      ],
      ids,
    );
    // The story's development hours come from its sub-tasks (3 + 5); its testing hours stay with the QC engineer.
    expect(result.hoursByAccount).toEqual({ "dev-1": 3, "dev-2": 5, "qc-1": 4 });
    // Sub-task hours count for their story, so the planner knows Jira covers it.
    expect(result.storyKeys).toEqual({ development: ["ABC-10"], testing: ["ABC-10"] });
  });

  it("leaves out statuses that do not count and keeps hours nobody can take as unassigned", () => {
    const result = sumOpenSprintHours(
      [
        issue("ABC-20", { status: "Done", assignee: "dev-1", development: 8 }),
        issue("ABC-21", { status: "Blocked", assignee: "dev-1", development: 8 }),
        issue("ABC-22", { assignee: null, qc: null, development: 2, testing: 1 }),
        issue("ABC-22", { assignee: "dev-1", development: 99 }),
      ],
      ids,
    );
    expect(result).toEqual({
      hoursByAccount: {},
      unassignedHours: 3,
      subtaskCount: 1,
      storyKeys: { development: ["ABC-22"], testing: ["ABC-22"] },
    });
  });

  it("cannot match a QC engineer written as plain text", () => {
    const result = sumOpenSprintHours([issue("ABC-30", { assignee: "dev-1", qc: "qc-1", development: 1, testing: 2 })], {
      ...ids,
      qcEngineerIsUser: false,
    });
    expect(result).toEqual({
      hoursByAccount: { "dev-1": 1 },
      unassignedHours: 2,
      subtaskCount: 1,
      storyKeys: { development: ["ABC-30"], testing: ["ABC-30"] },
    });
  });
});
