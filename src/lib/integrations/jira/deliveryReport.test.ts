import { describe, expect, it } from "vitest";
import {
  activityFlagsForIssue,
  assembleDeliveryReport,
  includeDeliveryActivity,
  buildDeliveryRecords,
  compareDeliveryRecords,
  compareDeliveryList,
  buildDeliverySearchJql,
  changelogInstant,
  changelogsByIssueId,
  classifyDeliveryIssue,
  scheduleMarkFor,
  formatDeliveryReleaseDate,
  shareOfTotal,
  sprintScheduleLabel,
  scheduleShareCounts,
  settleDeliveryRows,
  hoursFromChildren,
  isExcludedDeliveryTicket,
  excludedDeliveryTypeJql,
  calendarDaysBetween,
  deliveryStatusForParent,
  isParentReleasedStatus,
  isProductTeamStatus,
  isUntouchedProductBacklog,
  keepDeliverySquadIssue,
  matchReleasedInPeriod,
  productionRolloutForIssue,
  releaseStatusForParent,
  resolveDeliveryRange,
  type DeliveryIssueInput,
} from "./deliveryReport";

const issue = (overrides: Partial<DeliveryIssueInput> & Pick<DeliveryIssueInput, "key">): DeliveryIssueInput => ({
  summary: overrides.key,
  issueType: "Story",
  status: "In Progress",
  statusCategoryChangeDate: null,
  parentKey: null,
  parentType: null,
  parentSummary: null,
  estimatedDevelopmentHours: null,
  estimatedTestingHours: null,
  changelog: [],
  activityAt: [],
  sprints: [],
  comment: null,
  ...overrides,
});

describe("parent release status", () => {
  it("treats Production, Done, and Released on the parent as fully released", () => {
    expect(isParentReleasedStatus("Production")).toBe(true);
    expect(isParentReleasedStatus("Done")).toBe(true);
    expect(isParentReleasedStatus("Released")).toBe(true);
    expect(deliveryStatusForParent("Done")).toBe("fully-released");
    expect(releaseStatusForParent("Production")).toBe("fully-released");
  });

  it("does not treat an open parent as released", () => {
    expect(deliveryStatusForParent("In Progress")).toBe("in-progress");
    expect(releaseStatusForParent("In Progress")).toBe("not-released");
    expect(deliveryStatusForParent("Ready for Production")).toBe("completed-not-released");
    expect(deliveryStatusForParent("Blocked")).toBe("blocked");
    expect(deliveryStatusForParent("Discoped")).toBe("cancelled");
    expect(deliveryStatusForParent("To Do")).toBe("backlog");
    expect(deliveryStatusForParent("Backlog")).toBe("backlog");
    expect(isProductTeamStatus("In Design")).toBe(true);
    expect(isProductTeamStatus("Product Backlog")).toBe(true);
    expect(isProductTeamStatus("Backlog")).toBe(false);
    expect(deliveryStatusForParent("")).toBe("no-status");
    expect(deliveryStatusForParent("Waiting on vendor")).toBe("other");
  });
});

describe("period matching", () => {
  const released = issue({
    key: "DEF-1",
    status: "Production",
    changelog: [{ created: "2026-03-10T12:00:00.000Z", toStatus: "Production" }],
    activityAt: ["2026-02-02T12:00:00.000Z"],
    sprints: [
      {
        id: 9,
        name: "Sprint 9",
        state: "closed",
        startDate: "2026-02-01T00:00:00.000Z",
        endDate: "2026-02-14T00:00:00.000Z",
      },
    ],
  });

  it("keeps a story worked in February out of a March release view", () => {
    expect(matchReleasedInPeriod(released, "2026-02-01", "2026-02-28").matched).toBe(false);
    expect(matchReleasedInPeriod(released, "2026-03-01", "2026-03-31").matched).toBe(true);
  });

  it("uses the status-category date only when the changelog has no release transition", () => {
    const quiet = issue({
      key: "DEF-2",
      status: "Done",
      statusCategoryChangeDate: "2026-04-02T08:00:00.000Z",
    });
    const match = matchReleasedInPeriod(quiet, "2026-04-01", "2026-04-30");
    expect(match).toMatchObject({ matched: true, source: "status-category" });
  });

  it("uses the last status change inside the dates and marks one sprint as on time", () => {
    const slipped = issue({
      key: "DEF-3",
      status: "In Progress",
      changelog: [
        { created: "2026-03-02T00:00:00.000Z", toStatus: "Blocked" },
        { created: "2026-03-10T00:00:00.000Z", toStatus: "In Progress" },
      ],
      sprints: [{ id: 9, name: "Sprint 9", state: "active", startDate: "2026-03-01T00:00:00.000Z", endDate: "2026-03-14T00:00:00.000Z" }],
    });
    expect(classifyDeliveryIssue(slipped, "2026-03-01", "2026-03-31", new Set([9]))).toEqual({
      outcome: "still-working",
      outcomeAt: null,
    });
    const movedOn = issue({
      key: "DEF-3B",
      status: "In Progress",
      changelog: [
        { created: "2026-11-16T00:00:00.000Z", toStatus: "To Do" },
        { created: "2026-11-26T00:00:00.000Z", toStatus: "In Progress" },
      ],
    });
    expect(classifyDeliveryIssue(movedOn, "2026-11-02", "2026-12-02", new Set())).toEqual({
      outcome: "still-working",
      outcomeAt: null,
    });
    const live = issue({
      key: "DEF-3C",
      issueType: "Epic",
      status: "Production",
      statusCategoryChangeDate: "2026-11-16T08:20:47.782+0200",
      changelog: [{ created: "2026-11-10T00:00:00.000Z", toStatus: "In Progress" }],
    });
    expect(classifyDeliveryIssue(live, "2026-11-02", "2026-12-02", new Set())).toMatchObject({
      outcome: "shipped",
    });
    expect(
      buildDeliveryRecords([live], "worked", "2026-11-02", "2026-12-02", new Set(), "2026-12-02T00:00:00.000Z").map(
        (record) => record.key,
      ),
    ).toEqual([]);
    const shipped = issue({
      key: "DEF-4",
      status: "Production",
      changelog: [{ created: "2026-03-12T00:00:00.000Z", toStatus: "Production" }],
      sprints: [{ id: 9, name: "Sprint 9", state: "closed", startDate: "2026-03-01T00:00:00.000Z", endDate: "2026-03-14T00:00:00.000Z" }],
    });
    expect(classifyDeliveryIssue(shipped, "2026-03-01", "2026-03-31", new Set([9]))?.outcome).toBe("shipped");
    expect(scheduleMarkFor("shipped", 1)).toBe("on-time");
    expect(scheduleMarkFor("shipped", 2)).toBe("carried-over");
    expect(sprintScheduleLabel(0, true)).toBe("No sprint");
    expect(sprintScheduleLabel(1, false)).toBe("Not on production");
    expect(sprintScheduleLabel(1, true)).toBe("On time");
    expect(sprintScheduleLabel(3, false)).toBe("Carried over");
    expect(
      scheduleShareCounts([
        { sprintCount: 0, productionRollout: "fully" },
        { sprintCount: 1, productionRollout: "fully" },
        { sprintCount: 1, productionRollout: "not-on-production" },
        { sprintCount: 3, productionRollout: "fully" },
        { sprintCount: 2, productionRollout: "partially" },
      ]),
    ).toEqual({ carriedOver: 2, onTime: 1, notOnProduction: 1, noSprint: 1 });
    expect(shareOfTotal(42, 100)).toBe("42%");
    expect(shareOfTotal(1, 3)).toBe("33.3%");
    expect(shareOfTotal(0, 0)).toBe("0%");
    expect(formatDeliveryReleaseDate("2026-12-02T14:15:16.811+0200")).toBe("02 Dec 2026");
    expect(formatDeliveryReleaseDate("2026-01-09T00:00:00.000Z")).toBe("09 Jan 2026");
    expect(formatDeliveryReleaseDate(null)).toBe("-");
    const settled = settleDeliveryRows([
      { ...assembleDeliveryReport({
        mode: "released",
        from: "2026-03-01",
        to: "2026-03-31",
        issues: [shipped],
        overlappingSprintIds: [9],
        truncated: false,
        warnings: [],
        nowIso: "2026-03-31T00:00:00.000Z",
      }).records[0]!, outcome: "still-working" },
    ]);
    expect(settled.records).toHaveLength(1);
    expect(settled.stillWorking).toEqual([]);
  });

  it("counts calendar days and leaves a reversed span empty", () => {
    expect(calendarDaysBetween("2026-03-01T00:00:00.000Z", "2026-03-04T00:00:00.000Z")).toBe(3);
    expect(calendarDaysBetween(null, "2026-03-04T00:00:00.000Z")).toBeNull();
  });
});

describe("epic grouping", () => {
  const epic = issue({
    key: "DEF-100",
    summary: "Checkout",
    issueType: "Epic",
    status: "In Progress",
    estimatedDevelopmentHours: 40,
    changelog: [{ created: "2026-03-04T00:00:00.000Z", toStatus: "In Progress" }],
    activityAt: ["2026-03-04T00:00:00.000Z"],
  });
  const releasedChild = issue({
    key: "DEF-101",
    summary: "Pay",
    status: "Production",
    parentKey: "DEF-100",
    parentType: "Epic",
    parentSummary: "Checkout",
    estimatedDevelopmentHours: 8,
    estimatedTestingHours: 2,
    changelog: [
      { created: "2026-03-01T00:00:00.000Z", toStatus: "In Progress" },
      { created: "2026-03-20T00:00:00.000Z", toStatus: "Production" },
    ],
    activityAt: ["2026-03-20T00:00:00.000Z"],
  });
  const openChild = issue({
    key: "DEF-102",
    summary: "Refunds",
    status: "In Progress",
    parentKey: "DEF-100",
    parentType: "Epic",
  });
  const technical = issue({
    key: "DEF-200",
    summary: "Upgrade logs",
    issueType: "Technical Task",
    status: "Done",
    changelog: [{ created: "2026-03-05T00:00:00.000Z", toStatus: "Done" }],
    activityAt: ["2026-03-05T00:00:00.000Z"],
  });

  it("lists each story that reached a final state and leaves the epic and the open story out", () => {
    const report = assembleDeliveryReport({
      mode: "released",
      from: "2026-03-01",
      to: "2026-03-31",
      issues: [epic, releasedChild, openChild, technical],
      overlappingSprintIds: [],
      truncated: false,
      warnings: [],
      nowIso: "2026-03-31T00:00:00.000Z",
    });
    expect(report.records.map((record) => record.key)).toEqual(["DEF-101", "DEF-200"]);
    expect(report.records[0]).toMatchObject({
      recordType: "Story",
      outcome: "shipped",
      estimatedDevelopmentHours: 8,
      parentEpicKey: "DEF-100",
      parentEpicName: "Checkout",
    });
    expect(report.records[0]?.children).toEqual([]);
    expect(report.records[1]).toMatchObject({ outcome: "shipped" });
    expect(report.summary.recordCount).toBe(2);
    expect(report.summary.shipped).toBe(2);
    expect(report.stillWorking).toEqual([]);
  });

  it("keeps each child and does not replace them with one epic total", () => {
    const parent = issue({
      key: "DEF-100",
      summary: "Checkout",
      issueType: "Epic",
      status: "To Do",
      estimatedDevelopmentHours: 40,
      changelog: [{ created: "2026-03-04T00:00:00.000Z", toStatus: "In Progress" }],
    });
    const story = issue({
      key: "DEF-1",
      summary: "Pay",
      issueType: "Story",
      status: "Done",
      parentKey: "DEF-100",
      parentType: "Epic",
      parentSummary: "Checkout",
      estimatedDevelopmentHours: 12,
      changelog: [{ created: "2026-03-10T00:00:00.000Z", toStatus: "Done" }],
    });
    const technicalTask = issue({
      key: "DEF-2",
      summary: "Logs",
      issueType: "Technical Task",
      status: "Done",
      parentKey: "DEF-100",
      parentType: "Epic",
      parentSummary: "Checkout",
      estimatedDevelopmentHours: 4,
      changelog: [{ created: "2026-03-11T00:00:00.000Z", toStatus: "Done" }],
    });
    const report = assembleDeliveryReport({
      mode: "worked",
      from: "2026-03-01",
      to: "2026-03-31",
      issues: [parent, story, technicalTask],
      overlappingSprintIds: [],
      truncated: false,
      warnings: [],
      nowIso: "2026-03-31T00:00:00.000Z",
    });
    expect(report.records.map((record) => record.key)).toEqual(["DEF-1", "DEF-2"]);
    expect(report.records.map((record) => record.estimatedDevelopmentHours)).toEqual([12, 4]);
    expect(report.summary.totalEstimatedDevelopmentHours).toBe(16);
    expect(report.records.every((record) => record.recordType !== "Epic")).toBe(true);
  });

  it("keeps a squad story as its own row when its epic was not loaded for this squad", () => {
    const child = issue({
      key: "DEF-101",
      summary: "Q2S5 - Alpha",
      status: "Done",
      parentKey: "DEF-100",
      parentType: "Epic",
      parentSummary: "Other squad epic",
      changelog: [{ created: "2026-03-18T00:00:00.000Z", toStatus: "Done" }],
    });
    const records = buildDeliveryRecords([child], "worked", "2026-03-01", "2026-03-31", new Set(), "2026-03-31T00:00:00.000Z");
    expect(records.map((record) => record.key)).toEqual(["DEF-101"]);
    expect(records[0]?.recordType).toBe("Story");
  });

});

describe("range and jql", () => {
  it("rejects a custom range longer than a year", () => {
    expect(
      resolveDeliveryRange("custom", new Date("2026-03-20T00:00:00.000Z"), "2024-01-01", "2026-03-01"),
    ).toEqual({ error: "A custom range can be at most 1 year." });
  });

  it("keeps backlog that entered a sprint and leaves untouched product backlog out", () => {
    const records = buildDeliveryRecords(
      [
        issue({ key: "DEF-1", status: "In Design" }),
        issue({ key: "DEF-2", status: "Product Backlog" }),
        issue({ key: "DEF-3", status: "Backlog" }),
        issue({
          key: "DEF-4",
          status: "To Do",
          changelog: [{ created: "2026-02-02T00:00:00.000Z", toStatus: "In Progress" }],
        }),
        issue({
          key: "DEF-5",
          status: "Backlog",
          sprints: [{ id: 4, name: "Sprint 4", state: "closed", startDate: null, endDate: null }],
        }),
        issue({ key: "DEF-6", status: "To Do", wasInSprint: true }),
      ],
      "worked",
      "2026-03-01",
      "2026-03-31",
      new Set(),
      "2026-03-31T00:00:00.000Z",
    );
    expect(records.map((record) => record.key)).toEqual([]);
    expect(isUntouchedProductBacklog(issue({ key: "DEF-3", status: "Backlog" }))).toBe(true);
    expect(isUntouchedProductBacklog(issue({ key: "DEF-6", status: "To Do", wasInSprint: true }))).toBe(false);
  });

  it("keeps a searched issue that has no changelog yet", () => {
    const bare = issue({ key: "DEF-9", status: "To Do", squadCommitted: true });
    const records = buildDeliveryRecords([bare], "worked", "2026-03-01", "2026-03-31", new Set(), "2026-03-31T00:00:00.000Z", new Set(["DEF-9"]));
    expect(records.map((record) => record.key)).toEqual(["DEF-9"]);
    expect(records[0]?.deliveryStatus).toBe("backlog");
  });

  it("keeps a final state on the main list and a later in-progress move as still working", () => {
    const workedOnly = issue({
      key: "DEF-1",
      activityAt: ["2026-03-02T00:00:00.000Z"],
      changelog: [{ created: "2026-03-02T00:00:00.000Z", toStatus: "In Progress" }],
    });
    const releasedOnly = issue({
      key: "DEF-2",
      status: "Done",
      statusCategoryChangeDate: "2026-03-08T00:00:00.000Z",
    });
    const records = buildDeliveryRecords(
      [workedOnly, releasedOnly],
      "released",
      "2026-03-01",
      "2026-03-31",
      new Set(),
      "2026-03-31T00:00:00.000Z",
    );
    expect(records.map((record) => [record.key, record.workedInPeriod, record.releasedInPeriod])).toEqual([
      ["DEF-1", true, false],
    ]);
    expect(records[0]?.inProgressAtPeriodEnd).toBe(true);
  });

  it("drops a squad ticket when nothing in the dates reached a final state", () => {
    const quiet = issue({ key: "DEF-8", status: "To Do", squadCommitted: true });
    const records = buildDeliveryRecords(
      [quiet],
      "worked",
      "2026-03-01",
      "2026-03-31",
      new Set(),
      "2026-03-31T00:00:00.000Z",
    );
    expect(records).toEqual([]);
  });

  it("leaves saved issue types, automation, and design tickets out of the list", () => {
    const savedTypes = ["IR", "Infra Request", "Lab Test", "Lab Test Set", "Design Task"];
    expect(isExcludedDeliveryTicket("IR", undefined, undefined, savedTypes)).toBe(true);
    expect(isExcludedDeliveryTicket("Infra Request", undefined, undefined, savedTypes)).toBe(true);
    expect(isExcludedDeliveryTicket("Lab Test", undefined, undefined, savedTypes)).toBe(true);
    expect(isExcludedDeliveryTicket("Lab Test Set", undefined, undefined, savedTypes)).toBe(true);
    expect(isExcludedDeliveryTicket("Lab Test")).toBe(false);
    expect(isExcludedDeliveryTicket("Test Automation Task")).toBe(true);
    expect(isExcludedDeliveryTicket("Story", "QA automation for checkout")).toBe(true);
    expect(isExcludedDeliveryTicket("Story", "Checkout page design")).toBe(true);
    expect(isExcludedDeliveryTicket("Design Task", "New icon")).toBe(true);
    expect(isExcludedDeliveryTicket("Story", "Pay with card", "In Design")).toBe(true);
    expect(isExcludedDeliveryTicket("Story", "Zone pricing", "Final Design")).toBe(true);
    expect(isExcludedDeliveryTicket("Story", "Zone pricing", "Initial Design")).toBe(true);
    expect(isExcludedDeliveryTicket("Technical Task", "Add refund checks")).toBe(false);
    const records = buildDeliveryRecords(
      [
        issue({ key: "DEF-7", issueType: "IR" }),
        issue({ key: "DEF-5", issueType: "Lab Test" }),
        issue({ key: "DEF-4", issueType: "Lab Test Set" }),
        issue({ key: "DEF-6", issueType: "Test Automation Task" }),
        issue({
          key: "DEF-8",
          issueType: "Story",
          status: "Done",
          changelog: [{ created: "2026-03-04T00:00:00.000Z", toStatus: "Done" }],
        }),
        issue({
          key: "DEF-3",
          summary: "Automation coverage for pay",
          status: "Done",
          changelog: [{ created: "2026-03-04T00:00:00.000Z", toStatus: "Done" }],
        }),
        issue({
          key: "DEF-2",
          summary: "Design the pay screen",
          status: "Done",
          changelog: [{ created: "2026-03-04T00:00:00.000Z", toStatus: "Done" }],
        }),
      ],
      "worked",
      "2026-03-01",
      "2026-03-31",
      new Set(),
      "2026-03-31T00:00:00.000Z",
      undefined,
      savedTypes,
    );
    expect(records.map((record) => record.key)).toEqual(["DEF-8"]);
  });

  it("searches tickets that reached a final state inside the dates", () => {
    const jql = buildDeliverySearchJql({
      projectKey: "def",
      squadClause: 'cf[10001] = "100"',
      scope: "parent",
      from: "2026-03-01",
      to: "2026-03-31",
    });
    expect(jql).toContain('project = "DEF"');
    expect(jql).toContain("issuetype not in subTaskIssueTypes()");
    expect(jql).not.toContain('issuetype != "Epic"');
    expect(jql).toContain('updated >= "2026-03-01"');
    expect(jql).toContain('updated < "2026-04-01"');
    expect(jql).not.toContain("statusCategoryChangedDate");
    expect(jql).toContain(excludedDeliveryTypeJql());
    expect(jql).toContain("ORDER BY updated DESC");
    expect(jql).toContain('summary !~ "automation"');
    expect(jql).toContain('summary !~ "design"');
    expect(jql).not.toContain("status CHANGED");
    const withSprints = buildDeliverySearchJql({
      projectKey: "def",
      squadClause: 'cf[10001] = "100"',
      scope: "parent",
      from: "2026-03-01",
      to: "2026-03-31",
      sprintIds: [4, 5],
    });
    expect(withSprints).toContain("sprint in (4, 5)");
    const subtasks = buildDeliverySearchJql({
      projectKey: "def",
      squadClause: 'cf[10001] = "100"',
      scope: "subtask",
      from: "2026-03-01",
      to: "2026-03-31",
    });
    expect(subtasks).toContain("issuetype in subTaskIssueTypes()");
    expect(subtasks).toContain('updated >= "2026-03-01"');
  });

  it("drops a ticket whose Squad field is another squad", () => {
    const other = { id: "200", value: "Platform" };
    const ours = { id: "100", value: "Alpha" };
    expect(keepDeliverySquadIssue(other, "100", "parent-check")).toBe(false);
    expect(keepDeliverySquadIssue(ours, "100", "squad-search")).toBe(true);
    expect(keepDeliverySquadIssue(null, "100", "parent-check")).toBe(false);
    expect(keepDeliverySquadIssue(null, "100", "squad-search")).toBe(true);
    expect(keepDeliverySquadIssue([other, ours], "100", "squad-search")).toBe(true);
  });

  it("shows a subtask on its own when its parent story is not in this squad", () => {
    const alone = issue({
      key: "DEF-9",
      summary: "[FE] Pay",
      issueType: "Sub-task",
      isSubtask: true,
      parentKey: "DEF-1",
      status: "Done",
      changelog: [{ created: "2026-03-09T00:00:00.000Z", toStatus: "Done" }],
    });
    const parent = issue({
      key: "DEF-1",
      status: "Done",
      changelog: [{ created: "2026-03-09T00:00:00.000Z", toStatus: "Done" }],
    });
    const withParent = issue({
      key: "DEF-2",
      summary: "[FE] Pay",
      issueType: "Sub-task",
      isSubtask: true,
      parentKey: "DEF-1",
      status: "Done",
      changelog: [{ created: "2026-03-09T00:00:00.000Z", toStatus: "Done" }],
    });
    const records = buildDeliveryRecords(
      [alone],
      "worked",
      "2026-03-01",
      "2026-03-31",
      new Set(),
      "2026-03-31T00:00:00.000Z",
    );
    expect(records.map((record) => record.key)).toEqual(["DEF-9"]);
    expect(records[0]?.recordType).toBe("Sub-task");
    const hidden = buildDeliveryRecords(
      [parent, withParent],
      "worked",
      "2026-03-01",
      "2026-03-31",
      new Set(),
      "2026-03-31T00:00:00.000Z",
    );
    expect(hidden.map((record) => record.key)).toEqual(["DEF-1"]);
  });
});

describe("activity flags", () => {
  it("keeps worked, completed, and released independent of today's status", () => {
    const from = "2026-03-01";
    const to = "2026-03-31";
    const flags = (overrides: Partial<DeliveryIssueInput>) =>
      activityFlagsForIssue(issue({ key: "DEF-F", ...overrides }), from, to, new Set());
    expect(flags({
      status: "Done",
      changelog: [{ created: "2026-02-01T00:00:00.000Z", toStatus: "Done" }],
    })).toMatchObject({ workedInPeriod: false, completedInPeriod: false, releasedInPeriod: false });
    expect(flags({
      status: "Production",
      changelog: [{ created: "2026-03-12T00:00:00.000Z", toStatus: "Production" }],
    })).toMatchObject({ workedInPeriod: false, completedInPeriod: false, releasedInPeriod: true });
    expect(flags({
      status: "Production",
      changelog: [
        { created: "2026-03-04T00:00:00.000Z", toStatus: "Done" },
        { created: "2026-04-02T00:00:00.000Z", toStatus: "Production", fromStatus: "Done" },
      ],
    })).toMatchObject({
      workedInPeriod: true,
      completedInPeriod: true,
      releasedInPeriod: false,
      completedNotReleased: true,
    });
    expect(flags({
      issueType: "Technical Task",
      status: "Done",
      changelog: [{ created: "2026-03-12T00:00:00.000Z", toStatus: "Done" }],
    })).toMatchObject({ completedInPeriod: true, releasedInPeriod: true, completedNotReleased: false });
    expect(flags({
      issueType: "Task",
      status: "Done",
      changelog: [{ created: "2026-03-12T00:00:00.000Z", toStatus: "Done" }],
    })).toMatchObject({ completedInPeriod: true, releasedInPeriod: true, completedNotReleased: false });
    const technical = buildDeliveryRecords(
      [issue({
        key: "DEF-T",
        issueType: "Technical Task",
        status: "Done",
        changelog: [{ created: "2026-03-12T00:00:00.000Z", toStatus: "Done" }],
      })],
      "worked",
      from,
      to,
      new Set(),
      "2026-03-31T00:00:00.000Z",
    );
    expect(technical[0]?.productionReleaseDate).toBe("2026-03-12T00:00:00.000Z");
    expect(technical[0]?.releasedInPeriod).toBe(true);
    expect(includeDeliveryActivity(flags({ status: "Backlog", created: "2026-03-04T00:00:00.000Z" }))).toBe(false);
    expect(isExcludedDeliveryTicket("QA Automation")).toBe(true);
    expect(isExcludedDeliveryTicket("Technical Task")).toBe(false);
    expect(productionRolloutForIssue("Story", "Production")).toBe("fully");
    expect(productionRolloutForIssue("Story", "Done")).toBe("not-on-production");
    expect(productionRolloutForIssue("Bug", "Done")).toBe("fully");
    expect(productionRolloutForIssue("Task", "Done")).toBe("fully");
    expect(productionRolloutForIssue("Technical Task", "Done")).toBe("fully");
    expect(productionRolloutForIssue("Epic", "In Progress", [{ status: "Done", issueType: "Bug" }, { status: "In Progress", issueType: "Story" }])).toBe("partially");
    expect(productionRolloutForIssue("Epic", "In Progress", ["Production", "In Progress"])).toBe("partially");
    expect(productionRolloutForIssue("Epic", "In Progress", ["Production", "Released"])).toBe("fully");
    expect(productionRolloutForIssue("Epic", "Production", [])).toBe("fully");
  });
});

describe("child estimates", () => {
  it("uses a child's subtasks when the story field is empty, then sums those stories onto the epic", () => {
    const family = [
      { key: "ABC-1", parentKey: null, development: null, testing: null },
      { key: "ABC-2", parentKey: "ABC-1", development: null, testing: 5 },
      { key: "ABC-3", parentKey: "ABC-2", development: 2, testing: null },
      { key: "ABC-4", parentKey: "ABC-2", development: 8, testing: null },
      { key: "ABC-5", parentKey: "ABC-1", development: 6, testing: 6 },
    ];
    expect(hoursFromChildren(family, "ABC-2")).toMatchObject({ development: 10, testing: 5 });
    expect(hoursFromChildren(family, "ABC-5")).toMatchObject({ development: 6, testing: 6 });
    expect(hoursFromChildren(family, "ABC-1")).toMatchObject({ development: 16, testing: 11 });
  });

  it("rolls actual and review hours up the same way (own field wins, empty stays null)", () => {
    const family = [
      { key: "ABC-1", parentKey: null, development: 10, testing: 4, developmentActual: null, testingActual: 3, review: null },
      { key: "ABC-2", parentKey: "ABC-1", development: 6, testing: null, developmentActual: 7, testingActual: 1, review: 0.5 },
      { key: "ABC-3", parentKey: "ABC-1", development: 4, testing: null, developmentActual: 5.25, review: 1 },
    ];
    expect(hoursFromChildren(family, "ABC-1")).toEqual({
      development: 10,
      testing: 4,
      developmentActual: 12.25,
      testingActual: 3,
      review: 1.5,
    });
    expect(hoursFromChildren(family, "ABC-3")).toEqual({
      development: 4,
      testing: null,
      developmentActual: 5.25,
      testingActual: null,
      review: 1,
    });
  });
});

describe("bulk changelog", () => {
  it("groups status and sprint changes by issue id", () => {
    const grouped = changelogsByIssueId({
      issueChangeLogs: [
        {
          issueId: "10",
          changeHistories: [
            { created: "2026-05-02T00:00:00.000Z", items: [{ field: "status", toString: "Done" }] },
            { created: "2026-04-01T00:00:00.000Z", items: [{ field: "Sprint", fromString: "", toString: "Sprint 1" }] },
          ],
        },
        { issueId: 11, changeHistories: [] },
      ],
    });
    expect(grouped?.get("10")).toEqual({
      items: [{ created: "2026-05-02T00:00:00.000Z", fromStatus: null, toStatus: "Done" }],
      wasInSprint: true,
    });
    expect(grouped?.get("11")).toEqual({ items: [], wasInSprint: false });
    expect(changelogsByIssueId({ issues: [] })).toBeNull();
  });

  it("reads a unix-second changelog time as a date inside the report range", () => {
    const created = Date.parse("2026-11-15T12:00:00.000Z") / 1000;
    const grouped = changelogsByIssueId({
      issueChangeLogs: [
        {
          issueId: "10",
          changeHistories: [{ created, items: [{ field: "status", toString: "Done" }] }],
        },
      ],
    });
    const stamp = grouped?.get("10")?.items[0]?.created ?? null;
    expect(changelogInstant(created)).toBe("2026-11-15T12:00:00.000Z");
    expect(stamp).toBe("2026-11-15T12:00:00.000Z");
    const records = buildDeliveryRecords(
      [
        issue({
          key: "DEF-15",
          status: "Done",
          changelog: [{ created: stamp ?? "", toStatus: "Done" }],
        }),
      ],
      "worked",
      "2026-11-02",
      "2026-12-02",
      new Set(),
      "2026-12-02T00:00:00.000Z",
    );
    expect(records.map((record) => record.key)).toEqual(["DEF-15"]);
    expect(records[0]?.completedInPeriod).toBe(true);
    expect(records[0]?.releasedInPeriod).toBe(false);
    expect(records[0]?.productionReleaseDate).toBeNull();
  });
});

describe("delivery type order", () => {
  it("sorts Epic, Story, Technical Task, Task, Sub-task, Bug, then Production Bug", () => {
    const rows = [
      { key: "DEF-7", recordType: "Production Bug" },
      { key: "DEF-2", recordType: "Story" },
      { key: "DEF-6", recordType: "Bug" },
      { key: "DEF-4", recordType: "Task" },
      { key: "DEF-1", recordType: "Epic" },
      { key: "DEF-5", recordType: "Sub-task" },
      { key: "DEF-3", recordType: "Technical Task" },
      { key: "DEF-9", recordType: "Story" },
    ];
    expect(rows.slice().sort(compareDeliveryRecords).map((row) => row.key)).toEqual([
      "DEF-1",
      "DEF-2",
      "DEF-9",
      "DEF-3",
      "DEF-4",
      "DEF-5",
      "DEF-6",
      "DEF-7",
    ]);
  });

  it("sorts newest release date, then on production, then status, then type", () => {
    const row = (
      key: string,
      productionReleaseDate: string | null,
      productionRollout: "fully" | "partially" | "not-on-production",
      jiraStatus: string,
      recordType: string,
    ) => ({ key, productionReleaseDate, productionRollout, jiraStatus, recordType });
    const rows = [
      row("DEF-4", "2026-05-02T00:00:00.000Z", "fully", "Production", "Bug"),
      row("DEF-2", "2026-05-20T00:00:00.000Z", "not-on-production", "Done", "Story"),
      row("DEF-1", "2026-05-20T00:00:00.000Z", "fully", "In Progress", "Task"),
      row("DEF-3", "2026-05-20T00:00:00.000Z", "fully", "Done", "Bug"),
      row("DEF-5", "2026-05-20T00:00:00.000Z", "fully", "Done", "Story"),
      row("DEF-6", null, "fully", "Production", "Story"),
    ];
    expect(rows.slice().sort((left, right) => compareDeliveryList(left, right)).map((item) => item.key)).toEqual([
      "DEF-5",
      "DEF-3",
      "DEF-1",
      "DEF-2",
      "DEF-4",
      "DEF-6",
    ]);
  });
});

describe("done production mapping", () => {
  const rows = (issues: Parameters<typeof issue>[0][], from: string, to: string, trust: string[] = []) =>
    buildDeliveryRecords(
      issues.map((item) => issue(item)),
      "worked",
      from,
      to,
      new Set(),
      `${to}T23:59:59.999Z`,
      trust.length > 0 ? new Set(trust) : undefined,
    );

  it("treats a Done Bug, Task, Technical Task, and Spike as on production on the Done day", () => {
    for (const issueType of ["Bug", "Production Bug", "Task", "Technical Task", "Spike"]) {
      const listed = rows(
        [{
          key: "DEF-1",
          issueType,
          status: "Done",
          changelog: [
            { created: "2026-11-01T00:00:00.000Z", toStatus: "In Progress", fromStatus: "To Do" },
            { created: "2026-11-15T08:00:00.000Z", toStatus: "Done", fromStatus: "In Progress" },
          ],
        }],
        "2026-11-01",
        "2026-11-30",
      );
      expect(listed[0]).toMatchObject({
        productionRollout: "fully",
        releasedInPeriod: true,
        completedInPeriod: true,
        productionReleaseDate: "2026-11-15T08:00:00.000Z",
      });
      const before = rows(
        [{
          key: "DEF-1",
          issueType,
          status: "Done",
          changelog: [{ created: "2026-11-15T08:00:00.000Z", toStatus: "Done", fromStatus: "In Progress" }],
        }],
        "2026-10-01",
        "2026-10-31",
        ["DEF-1"],
      );
      expect(before[0]).toMatchObject({
        productionRollout: "not-on-production",
        releasedInPeriod: false,
        productionReleaseDate: null,
      });
      const after = rows(
        [{
          key: "DEF-1",
          issueType,
          status: "Done",
          changelog: [{ created: "2026-11-15T08:00:00.000Z", toStatus: "Done", fromStatus: "In Progress" }],
        }],
        "2026-11-20",
        "2026-11-30",
        ["DEF-1"],
      );
      expect(after[0]).toMatchObject({
        productionRollout: "fully",
        releasedInPeriod: false,
        productionReleaseDate: "2026-11-15T08:00:00.000Z",
      });
    }
  });

  it("counts a Technical Task that moved to Production as on production", () => {
    const listed = rows(
      [{
        key: "ABC-82395",
        issueType: "Technical Task",
        status: "Production",
        changelog: [
          { created: "2026-12-01T16:28:34.478+0200", toStatus: "UAT", fromStatus: "STAGING" },
          { created: "2026-12-02T14:15:16.811+0200", toStatus: "Production", fromStatus: "UAT" },
        ],
      }],
      "2026-11-02",
      "2026-12-02",
    );
    expect(listed[0]).toMatchObject({
      jiraStatus: "Production",
      productionRollout: "fully",
      releasedInPeriod: true,
      productionReleaseDate: "2026-12-02T14:15:16.811+0200",
    });
  });

  it("does not invent a release date when the Done changelog is missing", () => {
    const listed = rows(
      [{
        key: "DEF-1",
        issueType: "Bug",
        status: "Done",
        statusCategoryChangeDate: "2026-11-15T08:00:00.000Z",
        changelog: [],
      }],
      "2026-11-01",
      "2026-11-30",
      ["DEF-1"],
    );
    expect(listed[0]).toMatchObject({
      productionRollout: "not-on-production",
      releasedInPeriod: false,
      productionReleaseDate: null,
    });
  });

  it("treats Closed as on production and keeps an earlier Production day", () => {
    const closedOnly = rows(
      [{
        key: "DEF-C",
        issueType: "Story",
        status: "Closed",
        changelog: [{ created: "2026-11-15T08:00:00.000Z", toStatus: "Closed", fromStatus: "In Progress" }],
      }],
      "2026-11-01",
      "2026-11-30",
    );
    expect(closedOnly[0]).toMatchObject({
      productionRollout: "fully",
      releasedInPeriod: true,
      workedInPeriod: false,
      productionReleaseDate: "2026-11-15T08:00:00.000Z",
    });
    const closedAfterProduction = rows(
      [{
        key: "DEF-P",
        issueType: "Story",
        status: "Closed",
        changelog: [
          { created: "2026-10-01T08:00:00.000Z", toStatus: "Production", fromStatus: "In Progress" },
          { created: "2026-11-20T08:00:00.000Z", toStatus: "Closed", fromStatus: "Production" },
        ],
      }],
      "2026-11-01",
      "2026-11-30",
      ["DEF-P"],
    );
    expect(closedAfterProduction[0]).toMatchObject({
      productionRollout: "fully",
      releasedInPeriod: false,
      productionReleaseDate: "2026-10-01T08:00:00.000Z",
    });
  });

  it("hides a subtask when its parent is already a row in this squad", () => {
    const parent = {
      key: "DEF-P",
      issueType: "Story",
      status: "Production",
      changelog: [{ created: "2026-11-01T00:00:00.000Z", toStatus: "Production", fromStatus: "Ready for Production" }],
    };
    const subtask = {
      key: "DEF-S",
      issueType: "Sub-task",
      isSubtask: true,
      parentKey: "DEF-P",
      status: "Done",
      changelog: [{ created: "2026-11-12T09:00:00.000Z", toStatus: "Done", fromStatus: "In Progress" }],
    };
    expect(rows([parent, subtask], "2026-11-01", "2026-11-30").map((record) => record.key)).toEqual(["DEF-P"]);
  });

  it("keeps our subtask when the parent is another squad and uses the parent's release date", () => {
    const subtask = {
      key: "DEF-S",
      issueType: "Sub-task",
      isSubtask: true,
      parentKey: "DEF-OTHER",
      status: "Done",
      changelog: [{ created: "2026-11-12T09:00:00.000Z", toStatus: "Done", fromStatus: "In Progress" }],
      parentSnapshot: {
        issueType: "Story",
        status: "Production",
        changelog: [{ created: "2026-11-01T00:00:00.000Z", toStatus: "Production", fromStatus: "Ready for Production" }],
      },
    };
    const listed = rows([subtask], "2026-11-01", "2026-11-30");
    expect(listed.map((record) => record.key)).toEqual(["DEF-S"]);
    expect(listed[0]).toMatchObject({
      productionRollout: "fully",
      releasedInPeriod: true,
      productionReleaseDate: "2026-11-01T00:00:00.000Z",
    });
    const before = rows([subtask], "2026-10-01", "2026-10-31", ["DEF-S"]);
    expect(before[0]).toMatchObject({
      productionRollout: "not-on-production",
      releasedInPeriod: false,
      productionReleaseDate: null,
    });
  });

  it("uses a Technical Task parent's Done day when that parent is another squad", () => {
    const subtask = {
      key: "DEF-S",
      issueType: "Sub-task",
      isSubtask: true,
      parentKey: "DEF-OTHER",
      status: "In Progress",
      changelog: [{ created: "2026-11-04T00:00:00.000Z", toStatus: "In Progress", fromStatus: "To Do" }],
      parentSnapshot: {
        issueType: "Technical Task",
        status: "Done",
        changelog: [{ created: "2026-11-02T00:00:00.000Z", toStatus: "Done", fromStatus: "In Progress" }],
      },
    };
    expect(rows([subtask], "2026-11-01", "2026-11-30")[0]).toMatchObject({
      productionRollout: "fully",
      releasedInPeriod: true,
      productionReleaseDate: "2026-11-02T00:00:00.000Z",
    });
  });

  it("leaves our subtask without a release date when the other squad's parent is not on production", () => {
    const subtask = {
      key: "DEF-S",
      issueType: "Sub-task",
      isSubtask: true,
      parentKey: "DEF-OTHER",
      status: "Done",
      changelog: [{ created: "2026-11-12T09:00:00.000Z", toStatus: "Done", fromStatus: "In Progress" }],
      parentSnapshot: {
        issueType: "Story",
        status: "In Progress",
        changelog: [{ created: "2026-11-03T00:00:00.000Z", toStatus: "In Progress", fromStatus: "To Do" }],
      },
    };
    expect(rows([subtask], "2026-11-01", "2026-11-30")[0]).toMatchObject({
      productionRollout: "not-on-production",
      releasedInPeriod: false,
      completedInPeriod: true,
      productionReleaseDate: null,
    });
  });
});
