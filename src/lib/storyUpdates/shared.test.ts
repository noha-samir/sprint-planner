/** Unit tests for the Updates log and blocked sub-task rules shared by the Dashboard and the server. */
import { describe, expect, it } from "vitest";
import type { Task } from "@/lib/scheduler/types";
import {
  blockedSubtaskKeys,
  blockedSubtaskRows,
  latestUpdateByTask,
  needsBlockedQuestion,
  sortTasksByLastUpdate,
  staleUpdateDays,
  workingDaysSince,
  type StoryUpdateRow,
} from "./shared";

/** Friday–Saturday weekend, no holidays. */
const config = { weekendDays: [5, 6], extraHolidays: [] as string[] };
/** Wednesday 30 Dec 2026, midday (local time). */
const wednesday = new Date(2026, 11, 30, 12);

const subtask = (key: string, status: string) => ({ key, role: "be" as const, assigneeName: "Dev A", hours: 4, status });
const story = (status: string, jira?: Task["jira"]): Pick<Task, "status" | "jira"> => ({ status, jira });
const withSubtasks = (status: string): Task["jira"] => ({
  parentIssueKey: "ABC-1",
  lastPushedAt: null,
  subtasks: [subtask("ABC-2", status), subtask("ABC-5", "In Progress")],
  otherSubtasks: [{ key: "ABC-3", summary: "Copy", status: "Blocked" }],
});

describe("workingDaysSince", () => {
  it("counts the working days after the update's day", () => {
    expect(workingDaysSince("2026-12-27T10:00:00", wednesday, config)).toBe(3);
  });

  it("skips the weekend and public holidays", () => {
    expect(workingDaysSince("2026-12-24T10:00:00", new Date(2026, 11, 27, 9), config)).toBe(1);
    expect(workingDaysSince("2026-12-27T10:00:00", wednesday, { ...config, extraHolidays: ["2026-12-28"] })).toBe(2);
  });

  it("is 0 on the same day and for a bad date", () => {
    expect(workingDaysSince("2026-12-30T08:00:00", wednesday, config)).toBe(0);
    expect(workingDaysSince("not a date", wednesday, config)).toBe(0);
  });
});

describe("staleUpdateDays", () => {
  const sunday = new Date(2026, 11, 27, 9);

  it("warns after 5 working days without an update", () => {
    expect(staleUpdateDays({ status: "In Progress" }, "2026-12-20T10:00:00", sunday, config)).toBe(5);
    expect(staleUpdateDays({ status: "In Progress" }, "2026-12-21T10:00:00", sunday, config)).toBeNull();
  });

  it("never warns for a story that never had an update, or one that is finished", () => {
    expect(staleUpdateDays({ status: "In Progress" }, undefined, sunday, config)).toBeNull();
    for (const status of ["Production", "Done", "Closed", "Cancelled", "Discoped"]) {
      expect(staleUpdateDays({ status }, "2026-12-01T10:00:00", sunday, config)).toBeNull();
    }
  });
});

describe("blocked sub-tasks", () => {
  it("lists the blocked role and other sub-tasks", () => {
    expect(blockedSubtaskKeys(story("In Progress", withSubtasks("Blocked")))).toEqual(["ABC-2", "ABC-3"]);
    expect(blockedSubtaskKeys(story("In Progress"))).toEqual([]);
  });

  it("gives each blocked sub-task's role or summary and assignee for the dialog", () => {
    expect(blockedSubtaskRows(story("In Progress", withSubtasks("Blocked")))).toEqual([
      { key: "ABC-2", label: "Back-end", assigneeName: "Dev A", status: "Blocked" },
      { key: "ABC-3", label: "Copy", assigneeName: "", status: "Blocked" },
    ]);
  });

  it("asks the EM until a No covers every blocked sub-task", () => {
    const task = story("In Progress", withSubtasks("Blocked"));
    expect(needsBlockedQuestion(task, undefined)).toBe(true);
    expect(needsBlockedQuestion(task, ["ABC-2", "ABC-3"])).toBe(false);
    expect(needsBlockedQuestion(task, ["ABC-3"])).toBe(true);
  });

  it("does not ask when the story is already Blocked or nothing is blocked", () => {
    expect(needsBlockedQuestion(story("Blocked", withSubtasks("Blocked")), undefined)).toBe(false);
    expect(needsBlockedQuestion(story("In Progress", withSubtasks("Testing")), ["ABC-3"])).toBe(false);
  });
});

describe("sortTasksByLastUpdate", () => {
  it("puts the oldest last update first and stories with no update last, board order among equals", () => {
    const tasks = ["a", "b", "c", "d"].map((id) => ({ id }) as Task);
    const lastAt = new Map([
      ["a", "2026-12-20T10:00:00.000Z"],
      ["c", "2026-12-10T10:00:00.000Z"],
    ]);
    expect(sortTasksByLastUpdate(tasks, lastAt).map((task) => task.id)).toEqual(["c", "a", "b", "d"]);
  });
});

describe("latestUpdateByTask", () => {
  it("keeps the newest update of each story", () => {
    const row = (id: string, taskId: string, createdAt: string): StoryUpdateRow => ({
      id,
      taskId,
      text: "x",
      authorEmail: "dev-a@example.com",
      authorName: "Dev A",
      createdAt,
    });
    const latest = latestUpdateByTask([
      row("u1", "t1", "2026-12-20T10:00:00.000Z"),
      row("u2", "t1", "2026-12-22T10:00:00.000Z"),
      row("u3", "t2", "2026-12-21T10:00:00.000Z"),
    ]);
    expect(latest.get("t1")?.id).toBe("u2");
    expect(latest.get("t2")?.id).toBe("u3");
  });
});
