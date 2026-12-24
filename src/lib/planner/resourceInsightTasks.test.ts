import { describe, expect, it } from "vitest";
import {
  buildResourceInsightTaskRows,
  hoursForResourceOnTask,
  isResourceAssignedOnTask,
  resourceInsightDedupeKey,
} from "./resourceInsightTasks";
import type { Resource, Task } from "@/lib/scheduler/types";

const beAlex: Resource = { name: "Alex Rivera", type: "BE" };

const baseTask = (overrides: Partial<Task>): Task => ({
  id: "t1",
  storyName: "Story",
  storyLink: "https://jira.example/browse/ABC-1",
  poPriority: null,
  feDevs: [],
  feHours: 0,
  beDevs: ["Alex Rivera"],
  beHours: 0,
  androidDevs: [],
  androidHours: 0,
  iosDevs: [],
  iosHours: 0,
  needsIos: false,
  integrationHours: 0,
  integrationFlags: {
    needsDevOps: false,
    needsCdc: false,
    needsDbSync: false,
    needsOtherSquad: false,
    needsThirdParty: false,
  },
  qcs: [],
  qcHours: 0,
  bufferHours: 0,
  status: "To Do",
  ...overrides,
});

describe("resourceInsightTasks", () => {
  it("counts zero-hour assignments", () => {
    const task = baseTask({ beHours: 0 });
    expect(isResourceAssignedOnTask(task, beAlex)).toBe(true);
    expect(hoursForResourceOnTask(task, beAlex, [beAlex])).toBe(0);
  });

  it("matches nickname aliases on assignee labels", () => {
    const resource: Resource = { name: "Alex Rivera", type: "BE", nickname: "Alex" };
    const task = baseTask({ beDevs: ["Alex"], beHours: 8 });
    expect(isResourceAssignedOnTask(task, resource)).toBe(true);
    expect(hoursForResourceOnTask(task, resource, [resource])).toBe(8);
  });

  it("dedupes the same Jira key and keeps the higher-hour row", () => {
    const rows = buildResourceInsightTaskRows(
      [
        baseTask({ id: "a", beHours: 0, storyName: "Zero" }),
        baseTask({
          id: "b",
          beHours: 6,
          storyName: "With hours",
          storyLink: "https://jira.example/browse/ABC-1?focusedCommentId=1",
        }),
        baseTask({ id: "c", storyLink: "https://jira.example/browse/ABC-2", beHours: 2 }),
      ],
      beAlex,
      [beAlex],
    );

    expect(rows).toHaveLength(2);
    const br1 = rows.find((row) => resourceInsightDedupeKey({ id: row.taskId, storyLink: row.storyLink }) === "jira:ABC-1");
    expect(br1?.taskId).toBe("b");
    expect(br1?.totalHours).toBe(6);
    expect(br1?.storyLabel).toBe("With hours");
  });

  it("returns zero BE hours when story is in Testing", () => {
    const task = baseTask({ beHours: 12, status: "Testing", qcHours: 6, qcs: ["QC-1"] });
    expect(hoursForResourceOnTask(task, beAlex, [beAlex])).toBe(0);
  });

  it("skips next-sprint carry rows", () => {
    const rows = buildResourceInsightTaskRows(
      [baseTask({ carryToNextSprint: true, beHours: 4 })],
      beAlex,
      [beAlex],
    );
    expect(rows).toHaveLength(0);
  });

  it("hides Production and lists UAT / STAGING / Ready for Production as past dev with no hours", () => {
    const rows = buildResourceInsightTaskRows(
      [
        baseTask({ id: "prod", storyLink: "https://jira.example/browse/ABC-1", status: "Production", beHours: 8 }),
        baseTask({ id: "uat", storyLink: "https://jira.example/browse/ABC-2", status: "UAT", beHours: 8 }),
        baseTask({ id: "staging", storyLink: "https://jira.example/browse/ABC-3", status: "STAGING", beHours: 8 }),
        baseTask({ id: "rfp", storyLink: "https://jira.example/browse/ABC-4", status: "Ready for Production", beHours: 8 }),
        baseTask({ id: "todo", storyLink: "https://jira.example/browse/ABC-5", status: "To Do", beHours: 5 }),
      ],
      beAlex,
      [beAlex],
    );
    expect(rows.map((row) => [row.taskId, row.pastDev, row.totalHours])).toEqual([
      ["uat", true, 0],
      ["staging", true, 0],
      ["rfp", true, 0],
      ["todo", false, 5],
    ]);
  });

  it("counts a Technical Task for its Jira assignee with all Dev hours", () => {
    const technical = baseTask({
      issueType: "Technical Task",
      beDevs: [],
      feHours: 6,
      jiraAssigneeName: "Alex Rivera",
      status: "In Progress",
    });
    expect(isResourceAssignedOnTask(technical, beAlex)).toBe(true);
    expect(hoursForResourceOnTask(technical, beAlex, [beAlex])).toBe(6);
    expect(buildResourceInsightTaskRows([technical], beAlex, [beAlex])).toMatchObject([{ totalHours: 6, pastDev: false }]);
  });

  it("uses a Technical Task's FE/BE subtask assignees over the issue assignee and splits Dev hours", () => {
    const feSara: Resource = { name: "Jordan", type: "FE" };
    const roster = [beAlex, feSara];
    const technical = baseTask({
      issueType: "Technical Task",
      beDevs: [],
      feHours: 10,
      jiraAssigneeName: "Someone Else",
      jira: {
        parentIssueKey: "ABC-1",
        lastPushedAt: null,
        subtasks: [
          { key: "ABC-2", role: "be", assigneeName: "Alex Rivera", hours: 6 },
          { key: "ABC-3", role: "fe", assigneeName: "Jordan", hours: 4 },
        ],
      },
    });
    expect(isResourceAssignedOnTask(technical, beAlex)).toBe(true);
    expect(hoursForResourceOnTask(technical, beAlex, roster)).toBe(5);
    expect(hoursForResourceOnTask(technical, feSara, roster)).toBe(5);
  });

  it("ignores the Jira assignee on non-technical stories and Technical Tasks owned by someone else", () => {
    const story = baseTask({ beDevs: [], beHours: 4, jiraAssigneeName: "Alex Rivera" });
    const otherOwner = baseTask({ issueType: "Technical Task", beDevs: [], feHours: 6, jiraAssigneeName: "Someone Else" });
    expect(isResourceAssignedOnTask(story, beAlex)).toBe(false);
    expect(isResourceAssignedOnTask(otherOwner, beAlex)).toBe(false);
    expect(hoursForResourceOnTask(otherOwner, beAlex, [beAlex])).toBe(0);
  });

  it("tags origin from carriedFromPreviousSprint", () => {
    const rows = buildResourceInsightTaskRows(
      [
        baseTask({ id: "new", storyLink: "https://jira.example/browse/ABC-10", beHours: 4, carriedFromPreviousSprint: false }),
        baseTask({ id: "carry", storyLink: "https://jira.example/browse/ABC-11", beHours: 3, carriedFromPreviousSprint: true }),
      ],
      beAlex,
      [beAlex],
    );
    expect(rows.find((row) => row.taskId === "new")?.origin).toBe("new");
    expect(rows.find((row) => row.taskId === "carry")?.origin).toBe("carry");
  });

  it("lists stories assigned to a Product Manager via productManagers", () => {
    const pm: Resource = { name: "Pat Manager", type: "PM" };
    const task = baseTask({
      beDevs: [],
      beHours: 0,
      productManagers: ["Pat Manager"],
      storyLink: "https://jira.example/browse/ABC-99",
      storyName: "PM owned story",
    });
    expect(isResourceAssignedOnTask(task, pm)).toBe(true);
    const rows = buildResourceInsightTaskRows([task], pm, [pm]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.storyLabel).toBe("PM owned story");
    expect(rows[0]?.totalHours).toBe(0);
  });
});
