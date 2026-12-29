import { describe, expect, it } from "vitest";
import type { Task } from "@/lib/scheduler/types";
import { markSubtasksDone, pickSubtaskFinalStatus, subtaskFinalCandidates, subtaskStatusLeftAlone } from "./subtaskDone";

describe("sub-task final status", () => {
  it("follows the story: Production or Done → Done (else Production), Closed → Closed, others → none", () => {
    expect(subtaskFinalCandidates("Production")).toEqual(["Done", "Production"]);
    expect(subtaskFinalCandidates("Done")).toEqual(["Done", "Production"]);
    expect(subtaskFinalCandidates("Closed")).toEqual(["Closed"]);
    expect(subtaskFinalCandidates("Testing")).toBeNull();
  });

  it("picks the first one the sub-task's workflow has, or the first when the workflow is unknown", () => {
    expect(pickSubtaskFinalStatus(["Done", "Production"], new Set(["to do", "production", "closed"]))).toBe("Production");
    expect(pickSubtaskFinalStatus(["Done", "Production"], new Set(["done", "production"]))).toBe("Done");
    expect(pickSubtaskFinalStatus(["Done", "Production"], null)).toBe("Done");
  });
});

const task = (subtasks: NonNullable<Task["jira"]>["subtasks"]): Task =>
  ({
    id: "a",
    storyName: "Story",
    storyLink: "",
    poPriority: null,
    feDevs: [],
    feHours: 0,
    beDevs: [],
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
    productManagers: [],
    qcHours: 0,
    bufferHours: 0,
    carryToNextSprint: false,
    status: "Production",
    jira: { parentIssueKey: "ABC-1", lastPushedAt: null, subtasks },
  }) as Task;

describe("markSubtasksDone", () => {
  it("leaves finished subtasks alone and sets the open ones to Done", () => {
    expect(subtaskStatusLeftAlone("Done")).toBe(true);
    expect(subtaskStatusLeftAlone("Cancelled")).toBe(true);
    expect(subtaskStatusLeftAlone("In Progress")).toBe(false);

    const updated = markSubtasksDone(
      task([
        { key: "ABC-2", role: "fe", assigneeName: "Jordan", hours: 4, status: "In Progress" },
        { key: "ABC-3", role: "be", assigneeName: "Quinn", hours: 2, status: "Done" },
        { key: "ABC-4", role: "fe", assigneeName: "Quinn", hours: 1, status: "Cancelled" },
        { key: "ABC-5", role: "ios", assigneeName: "Avery", hours: 3 },
      ]),
    );

    expect(updated.jira?.subtasks.map((row) => row.status)).toEqual(["Done", "Done", "Cancelled", "Done"]);
  });
});
