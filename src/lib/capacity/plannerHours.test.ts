/** Planner estimates on the Capacity page: who gets which hours, and never the same story from Jira and the planner. */
import { describe, expect, it } from "vitest";
import { emptyTask } from "@/store/planner/defaults";
import type { Task } from "@/lib/scheduler/types";
import { plannerHoursByPerson, plannerStoryKey } from "./plannerHours";

const story = (patch: Partial<Task>): Task => ({
  ...emptyTask(),
  storyName: "Sample story",
  status: "To Do",
  ...patch,
});

describe("plannerHoursByPerson", () => {
  it("shares each part's hours between its developers and the QC hours between the QC engineers", () => {
    const hours = plannerHoursByPerson(
      [
        story({
          id: "s1",
          storyLink: "https://example.atlassian.net/browse/ABC-1",
          beDevs: ["Dev A", "Dev B"],
          beHours: 16,
          feDevs: ["Dev C"],
          feHours: 5,
          qcs: ["Tester D"],
          qcHours: 6,
          integrationHours: 4,
          bufferHours: 2,
        }),
      ],
      null,
    );
    expect(hours["Dev A"].hours).toBe(8);
    expect(hours["Dev B"].hours).toBe(8);
    expect(hours["Dev C"].hours).toBe(5);
    // Integration and buffer hours are nobody's: only the QC hours reach the tester.
    expect(hours["Tester D"]).toEqual({
      hours: 6,
      stories: [{ taskId: "s1", storyName: "Sample story", storyKey: "ABC-1", role: "qc", hours: 6 }],
    });
  });

  it("counts a story's hours of a kind from Jira once Jira has them, never both", () => {
    const tasks = [
      story({ id: "s1", storyLink: "ABC-1", beDevs: ["Dev A"], beHours: 10, qcs: ["Tester D"], qcHours: 4 }),
      story({ id: "s2", storyLink: "ABC-2", beDevs: ["Dev A"], beHours: 3 }),
    ];
    const hours = plannerHoursByPerson(tasks, { storyKeys: { development: ["ABC-1"], testing: [] } });
    // ABC-1's development is in Jira (not counted here); its testing is not in Jira yet; ABC-2 is planner only.
    expect(hours["Dev A"].hours).toBe(3);
    expect(hours["Tester D"].hours).toBe(4);
  });

  it("treats every story with a Jira key as Jira's when the last read did not keep story keys", () => {
    const tasks = [
      story({ id: "s1", storyLink: "ABC-1", beDevs: ["Dev A"], beHours: 10 }),
      story({ id: "s2", storyLink: "", beDevs: ["Dev A"], beHours: 2 }),
    ];
    expect(plannerHoursByPerson(tasks, { storyKeys: null })["Dev A"].hours).toBe(2);
  });

  it("uses the remaining hours, and skips released, uncounted and carried-over stories", () => {
    const hours = plannerHoursByPerson(
      [
        // Mark progress moved this story to QC: only the QC hours remain.
        story({ id: "s1", beDevs: ["Dev A"], beHours: 10, qcs: ["Tester D"], qcHours: 4, replanFromStep: "QC" }),
        // The EM confirmed 3 back-end hours left at the start of the sprint.
        story({ id: "s2", beDevs: ["Dev B"], beHours: 12, remainingBeHours: 3 }),
        story({ id: "s3", beDevs: ["Dev B"], beHours: 7, status: "Production" }),
        story({ id: "s4", beDevs: ["Dev B"], beHours: 7, status: "Blocked" }),
        story({ id: "s5", beDevs: ["Dev B"], beHours: 7, carryToNextSprint: true }),
        story({ id: "s6", beDevs: [], beHours: 9 }),
      ],
      null,
    );
    expect(hours["Dev A"]).toBeUndefined();
    expect(hours["Tester D"].hours).toBe(4);
    expect(hours["Dev B"].hours).toBe(3);
  });

  it("takes the story key from the last push before the story link", () => {
    expect(
      plannerStoryKey({ storyLink: "ABC-9", jira: { parentIssueKey: "abc-7", lastPushedAt: null, subtasks: [] } }),
    ).toBe("ABC-7");
    expect(plannerStoryKey({ storyLink: "no key here" })).toBeNull();
  });
});
