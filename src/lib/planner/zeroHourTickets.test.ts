import { describe, expect, it } from "vitest";
import type { Task } from "@/lib/scheduler/types";
import { gatherZeroHourTickets, groupZeroHourTicketsByStory, zeroHourReasonLabel } from "./zeroHourTickets";

const baseTask = (overrides: Partial<Task>): Task => ({
  id: "t1",
  storyName: "Pricing",
  storyLink: "https://jira.example/browse/VEN-1",
  poPriority: null,
  feDevs: [],
  feHours: 8,
  beDevs: [],
  beHours: 8,
  androidDevs: [],
  androidHours: 4,
  iosDevs: [],
  iosHours: 0,
  needsIos: false,
  integrationHours: 3,
  qcs: [],
  qcHours: 4,
  bufferHours: 2,
  status: "In Progress",
  issueType: "Story",
  ...overrides,
});

const keys = (tasks: Task[]) => gatherZeroHourTickets(tasks).map((row) => `${row.kind}:${row.issueKey}`);

describe("gatherZeroHourTickets", () => {
  it("includes a parent when only the testing estimate is zero, and when only development is zero", () => {
    const rows = gatherZeroHourTickets([
      baseTask({ qcHours: 0, carryToNextSprint: true }),
      baseTask({
        id: "dev",
        storyName: "Checkout",
        storyLink: "https://jira.example/browse/VEN-2",
        feHours: 0,
        beHours: 0,
        androidHours: 0,
        qcHours: 5,
      }),
      baseTask({
        id: "both",
        storyLink: "https://jira.example/browse/VEN-3",
        feHours: 8,
        beHours: 2,
        androidHours: 1,
        qcHours: 3,
      }),
    ]);

    expect(rows.map((row) => [row.issueKey, row.reason, row.kind])).toEqual([
      ["VEN-1", "zero", "parent"],
      ["VEN-2", "zero", "parent"],
    ]);
    expect(rows[0]).toMatchObject({ typeLabel: "Story", label: "VEN-1 · Pricing", copyable: true });
    expect(zeroHourReasonLabel("zero")).toBe("0h");
  });

  it("treats a missing testing estimate as no hours and ignores iOS when Needs iOS is off", () => {
    const rows = gatherZeroHourTickets([
      baseTask({
        qcHours: null as unknown as number,
        iosHours: 0,
        needsIos: false,
      }),
    ]);

    expect(rows).toEqual([
      expect.objectContaining({ issueKey: "VEN-1", kind: "parent", reason: "missing" }),
    ]);
    expect(zeroHourReasonLabel("missing")).toBe("no hours");
  });

  it("includes a subtask from its own hours and ignores the role total", () => {
    expect(
      keys([
        baseTask({
          feHours: 8,
          qcHours: 4,
          jira: {
            parentIssueKey: "VEN-1",
            lastPushedAt: null,
            subtasks: [{ key: "ven-12", role: "be", assigneeName: "Bea", hours: 0, status: "To Do" }],
          },
        }),
        baseTask({
          id: "role-only",
          storyLink: "https://jira.example/browse/VEN-4",
          feHours: 0,
          beHours: 6,
          androidHours: 2,
          qcHours: 4,
          jira: {
            parentIssueKey: "VEN-4",
            lastPushedAt: null,
            subtasks: [{ key: "VEN-5", role: "fe", assigneeName: "Ada", hours: 4, status: "To Do" }],
          },
        }),
      ]),
    ).toEqual(["subtask:VEN-12"]);
  });

  it("lists a zero-hour subtask and its parent when the parent estimate is also empty", () => {
    const rows = gatherZeroHourTickets([
      baseTask({
        qcHours: 0,
        jira: {
          parentIssueKey: "VEN-1",
          lastPushedAt: null,
          subtasks: [{ key: "VEN-6", role: "fe", assigneeName: "Ada", hours: null as unknown as number }],
        },
      }),
    ]);

    expect(rows.map((row) => [row.kind, row.issueKey, row.reason, row.typeLabel])).toEqual([
      ["subtask", "VEN-6", "missing", "Sub-task"],
      ["parent", "VEN-1", "zero", "Story"],
    ]);
    expect(rows[0].label).toBe("VEN-6 · Sub-task · Pricing");
  });

  it("includes a bug and a technical task when either estimate is empty", () => {
    expect(
      gatherZeroHourTickets([
        baseTask({
          id: "bug",
          storyName: "Crash",
          storyLink: "https://jira.example/browse/VEN-20",
          issueType: "Production Bug",
          feHours: 8,
          qcHours: 0,
        }),
        baseTask({
          id: "tech",
          storyName: "Migrate",
          storyLink: "https://jira.example/browse/VEN-21",
          issueType: "Technical Task",
          feHours: 0,
          beHours: 0,
          androidHours: 0,
          qcHours: 3,
        }),
        baseTask({
          id: "estimated",
          storyLink: "https://jira.example/browse/VEN-22",
          issueType: "Bug",
          feHours: 2,
          beHours: 0,
          androidHours: 0,
          qcHours: 1,
        }),
      ]).map((row) => [row.issueKey, row.typeLabel]),
    ).toEqual([
      ["VEN-20", "Production Bug"],
      ["VEN-21", "Technical Task"],
    ]);
  });

  it("skips a closed parent and its subtasks, and skips a Done subtask on its own", () => {
    expect(
      keys([
        baseTask({
          status: "Closed",
          qcHours: 0,
          jira: {
            parentIssueKey: "VEN-1",
            lastPushedAt: null,
            subtasks: [{ key: "VEN-7", role: "fe", assigneeName: "Ada", hours: 0, status: "To Do" }],
          },
        }),
        baseTask({
          id: "open",
          storyLink: "https://jira.example/browse/VEN-8",
          qcHours: 4,
          jira: {
            parentIssueKey: "VEN-8",
            lastPushedAt: null,
            subtasks: [
              { key: "VEN-3", role: "fe", assigneeName: "Ada", hours: 0, status: "Done" },
              { key: "VEN-9", role: "be", assigneeName: "Bea", hours: 0, status: "In Progress" },
            ],
          },
        }),
      ]),
    ).toEqual(["subtask:VEN-9"]);
  });

  it("leaves out design, test, and automation tickets, and keeps Latest and Testing status", () => {
    expect(
      keys([
        baseTask({ storyName: "Checkout test", qcHours: 0 }),
        baseTask({ id: "auto", storyName: "QA automation", storyLink: "https://jira.example/browse/VEN-10", qcHours: 0 }),
        baseTask({ id: "design-title", storyName: "Homepage design", storyLink: "https://jira.example/browse/VEN-11", qcHours: 0 }),
        baseTask({
          id: "design-type",
          storyName: "Icons",
          storyLink: "https://jira.example/browse/VEN-13",
          issueType: "Design Task",
          qcHours: 0,
        }),
        baseTask({
          id: "in-design",
          storyName: "Flow",
          storyLink: "https://jira.example/browse/VEN-14",
          status: "In Design",
          qcHours: 0,
          jira: {
            parentIssueKey: "VEN-14",
            lastPushedAt: null,
            subtasks: [{ key: "VEN-15", role: "fe", assigneeName: "Ada", hours: 0 }],
          },
        }),
        baseTask({
          id: "latest",
          storyName: "Latest pricing",
          storyLink: "https://jira.example/browse/VEN-16",
          status: "Testing",
          qcHours: 0,
        }),
        baseTask({
          id: "lab-test",
          storyName: "Suite",
          storyLink: "https://jira.example/browse/VEN-17",
          issueType: "Lab Test Set",
          qcHours: 0,
        }),
      ]),
    ).toEqual(["parent:VEN-16"]);
  });

  it("lists every subtask before every parent, and collapses duplicate links", () => {
    const rows = gatherZeroHourTickets([
      baseTask({
        id: "a",
        qcHours: 0,
        jira: {
          parentIssueKey: "VEN-1",
          lastPushedAt: null,
          subtasks: [{ key: "VEN-18", role: "fe", assigneeName: "Ada", hours: 0, status: "To Do" }],
        },
      }),
      baseTask({
        id: "b",
        storyName: "Same ticket",
        storyLink: "https://jira.example/browse/VEN-1",
        qcHours: 0,
      }),
      baseTask({
        id: "c",
        storyName: "Wallet",
        storyLink: "https://jira.example/browse/VEN-19",
        qcHours: 0,
      }),
      baseTask({
        id: "local",
        storyName: "Local only",
        storyLink: "",
        qcHours: 0,
        jira: {
          parentIssueKey: "",
          lastPushedAt: null,
          subtasks: [{ key: "", role: "fe", assigneeName: "Ada", hours: 0 }],
        },
      }),
    ]);

    expect(rows.map((row) => [row.kind, row.issueKey || row.taskId])).toEqual([
      ["subtask", "VEN-18"],
      ["parent", "VEN-1"],
      ["parent", "VEN-19"],
      ["parent", "local"],
    ]);
    expect(rows[3]).toMatchObject({ copyable: false, label: "Local only" });
  });
});

describe("Blocked and Production", () => {
  it("leaves out Blocked and Production stories and sub-tasks", () => {
    expect(
      keys([
        baseTask({ status: "Blocked", qcHours: 0 }),
        baseTask({ id: "prod", storyLink: "https://jira.example/browse/VEN-30", status: "Production", qcHours: 0 }),
        baseTask({
          id: "open",
          storyLink: "https://jira.example/browse/VEN-31",
          qcHours: 4,
          jira: {
            parentIssueKey: "VEN-31",
            lastPushedAt: null,
            subtasks: [
              { key: "VEN-32", role: "fe", assigneeName: "Ada", hours: 0, status: "Blocked" },
              { key: "VEN-33", role: "be", assigneeName: "Bea", hours: 0, status: "To Do" },
            ],
          },
        }),
      ]),
    ).toEqual(["subtask:VEN-33"]);
  });
});

describe("groupZeroHourTicketsByStory", () => {
  it("lists each story once in board order, with its 0-hour sub-tasks under it and a note outside the open sprint", () => {
    const groups = groupZeroHourTicketsByStory([
      baseTask({
        id: "a",
        qcHours: 0,
        jiraSprintState: "active",
        jira: {
          parentIssueKey: "VEN-1",
          lastPushedAt: null,
          subtasks: [
            { key: "VEN-40", role: "fe", assigneeName: "Ada", hours: 0, status: "To Do" },
            { key: "VEN-41", role: "be", assigneeName: "Bea", hours: 3, status: "To Do" },
          ],
        },
      }),
      baseTask({ id: "fine", storyLink: "https://jira.example/browse/VEN-42" }),
      baseTask({
        id: "only-subtasks",
        storyName: "Search",
        storyLink: "https://jira.example/browse/VEN-43",
        jiraSprintState: "closed",
        jira: {
          parentIssueKey: "VEN-43",
          lastPushedAt: null,
          subtasks: [{ key: "VEN-44", role: "android", assigneeName: "Cy", hours: null as unknown as number, status: "To Do" }],
        },
      }),
      baseTask({ id: "backlog", storyName: "Later", storyLink: "https://jira.example/browse/VEN-45", qcHours: 0, jiraSprintState: "none" }),
    ]);

    expect(
      groups.map((group) => [group.issueKey, group.story?.reason ?? "hours set", group.subtasks.map((row) => row.issueKey), group.sprintNote]),
    ).toEqual([
      ["VEN-1", "zero", ["VEN-40"], null],
      ["VEN-43", "hours set", ["VEN-44"], "closed sprint"],
      ["VEN-45", "zero", [], "no sprint"],
    ]);
    expect(groups[1]).toMatchObject({ storyName: "Search", typeLabel: "Story", link: "https://jira.example/browse/VEN-43" });
  });
});
