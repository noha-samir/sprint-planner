import { describe, expect, it } from "vitest";
import {
  buildResourceRow,
  buildTaskRows,
  childrenFromStored,
  diffRows,
  rowKey,
  sortedChildren,
  taskDataFromStored,
  type StoredTaskFallback,
} from "./boardRows";

const stored = (overrides: Partial<StoredTaskFallback> = {}): StoredTaskFallback => ({
  jiraAssigneeName: "Stored Assignee",
  jiraSprintId: 7,
  jiraSprintName: "Sprint 7",
  jiraSprintState: "active",
  parentIssueKey: "ABC-1",
  syncedFields: null,
  subtaskStatusByKey: new Map([["ABC-2", "In Progress"]]),
  ...overrides,
});

describe("buildTaskRows", () => {
  it("maps payload fields to columns with safe defaults", () => {
    const { data } = buildTaskRows({ storyName: "Login", feHours: "4", moStartDate: "2026-12-10" }, 3, "t1", undefined);
    expect(data).toMatchObject({
      id: "t1",
      position: 3,
      storyName: "Login",
      status: "TODO",
      feHours: 4,
      beHours: 0,
      mobileApp: "none",
      poPriority: null,
      jiraAssigneeName: null,
    });
    expect(data.moStartDate?.toISOString()).toBe("2026-12-10T00:00:00.000Z");
  });

  it("keeps stored Jira assignee and sprint when a stale client leaves them out", () => {
    const { data } = buildTaskRows({ storyName: "A" }, 0, "t1", stored());
    expect(data).toMatchObject({
      jiraAssigneeName: "Stored Assignee",
      jiraSprintId: 7,
      jiraSprintName: "Sprint 7",
      jiraSprintState: "active",
    });
  });

  it("clears the sprint when the client says the issue is in the backlog", () => {
    const { data } = buildTaskRows({ jiraSprintState: "none", jiraSprintId: 9 }, 0, "t1", stored());
    expect(data).toMatchObject({ jiraSprintId: null, jiraSprintName: null, jiraSprintState: "none" });
  });

  it("drops blank and duplicate assignees and tags", () => {
    const { children } = buildTaskRows(
      { feDevs: ["Ann", " Ann ", ""], beDevs: ["Bo"], moDevs: ["Cy"], tags: ["x", "x", "y"] },
      0,
      "t1",
      undefined,
    );
    expect(children.assignees).toEqual([
      { role: "FE", resourceName: "Ann" },
      { role: "BE", resourceName: "Bo" },
      { role: "ANDROID", resourceName: "Cy" },
    ]);
    expect(children.tags).toEqual(["x", "y"]);
  });

  it("keeps a stored sub-task status and Needs-push snapshot for the same Jira issue", () => {
    const synced = { storyName: "A", status: "TODO", feHours: 1 };
    const { children } = buildTaskRows(
      { jira: { parentIssueKey: "ABC-1", subtasks: [{ key: "ABC-2", role: "mo", hours: "3" }, { key: "ABC-2" }] } },
      0,
      "t1",
      stored({ syncedFields: synced }),
    );
    expect(children.subtasks).toEqual([{ key: "ABC-2", role: "android", assigneeName: "", hours: 3, status: "In Progress" }]);
    expect(children.link?.parentIssueKey).toBe("ABC-1");
  });

  it("keeps stored other sub-tasks when a client leaves them out; a sent list (even empty) replaces them", () => {
    const others = [{ key: "ABC-5", summary: "Design review", status: "To Do" }];
    const leftOut = buildTaskRows({ jira: { parentIssueKey: "ABC-1" } }, 0, "t1", stored({ otherSubtasks: others }));
    expect(leftOut.children.link?.otherSubtasks).toEqual(others);

    const cleared = buildTaskRows(
      { jira: { parentIssueKey: "ABC-1", otherSubtasks: [] } },
      0,
      "t1",
      stored({ otherSubtasks: others }),
    );
    expect(cleared.children.link?.otherSubtasks).toEqual([]);

    const otherIssue = buildTaskRows({ jira: { parentIssueKey: "ABC-9" } }, 0, "t1", stored({ otherSubtasks: others }));
    expect(otherIssue.children.link?.otherSubtasks).toEqual([]);
  });

  it("has no Jira link or sub-tasks without an issue key", () => {
    const { children } = buildTaskRows({ jira: { subtasks: [{ key: "ABC-2" }] } }, 0, "t1", undefined);
    expect(children.link).toBeNull();
    expect(children.subtasks).toEqual([]);
  });
});

describe("buildResourceRow", () => {
  it("keeps the saved Jira account when a stale client leaves it out, and defaults the type", () => {
    const row = buildResourceRow({ name: "Ann", type: "unknown", capacityHours: 72 }, 2, new Map([["ann", "acct-1"]]));
    expect(row).toEqual({
      name: "Ann",
      position: 2,
      type: "BE",
      capacityHours: 72,
      ownershipMode: null,
      ourSquadHours: null,
      nickname: null,
      jiraAccountId: "acct-1",
    });
  });
});

describe("stored rows compare equal to the rows that produced them", () => {
  it("finds no change after a save is read back", () => {
    const built = buildTaskRows(
      {
        storyName: "A",
        feDevs: ["Ann"],
        qcs: ["Qa"],
        tags: ["b", "a"],
        moStartDate: "2026-12-10",
        jira: { parentIssueKey: "ABC-1", lastPushedAt: "2026-12-01T10:00:00.000Z", subtasks: [{ key: "ABC-3", role: "fe", hours: 2 }] },
      },
      0,
      "t1",
      undefined,
    );
    // What the database hands back: same values, extra columns, different child order.
    const readBack = {
      ...built.data,
      squadId: "squad-a",
      createdAt: new Date(),
      assignees: [...built.children.assignees].reverse(),
      tags: built.children.tags.map((tag) => ({ tag })).reverse(),
      jiraLink: built.children.link && {
        ...built.children.link,
        subtasks: built.children.subtasks,
      },
    };
    expect(rowKey(taskDataFromStored(readBack))).toBe(rowKey(built.data));
    expect(rowKey(sortedChildren(childrenFromStored(readBack)))).toBe(rowKey(sortedChildren(built.children)));
  });

  it("treats a stored null list of other sub-tasks as the same as an empty one", () => {
    const built = buildTaskRows({ jira: { parentIssueKey: "ABC-1", otherSubtasks: [] } }, 0, "t1", undefined);
    const readBack = {
      ...built.data,
      assignees: [],
      tags: [],
      jiraLink: built.children.link && { ...built.children.link, otherSubtasks: null, subtasks: [] },
    };
    expect(rowKey(sortedChildren(childrenFromStored(readBack)))).toBe(rowKey(sortedChildren(built.children)));
  });
});

describe("diffRows", () => {
  it("splits rows into removed, added and changed", () => {
    const storedText = new Map([
      ["a", rowKey({ v: 1 })],
      ["b", rowKey({ v: 2 })],
      ["c", rowKey({ v: 3 })],
    ]);
    const next = [
      { key: "a", v: 1 },
      { key: "b", v: 20 },
      { key: "d", v: 4 },
    ];
    const diff = diffRows(storedText, next, (row) => row.key, (row) => rowKey({ v: row.v }));
    expect(diff.removed).toEqual(["c"]);
    expect(diff.added.map((row) => row.key)).toEqual(["d"]);
    expect(diff.changed.map((row) => row.key)).toEqual(["b"]);
  });
});
