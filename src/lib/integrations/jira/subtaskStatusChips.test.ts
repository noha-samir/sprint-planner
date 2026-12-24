import { describe, expect, it } from "vitest";
import { buildSubtaskStatusChips, countJiraSubtasks } from "./subtaskStatusChips";

const withSubtasks = (subtasks: NonNullable<Parameters<typeof buildSubtaskStatusChips>[0]["jira"]>["subtasks"]) => ({
  jira: { parentIssueKey: "ABC-1", lastPushedAt: null, subtasks },
});

describe("buildSubtaskStatusChips", () => {
  it("returns nothing when the story has no linked subtasks", () => {
    expect(buildSubtaskStatusChips({})).toEqual([]);
    expect(buildSubtaskStatusChips(withSubtasks([]))).toEqual([]);
  });

  it("orders BE, FE, Android, iOS and labels each chip with its status", () => {
    const chips = buildSubtaskStatusChips(
      withSubtasks([
        { key: "ABC-4", role: "ios", assigneeName: "Quinn", hours: 3, status: "To Do" },
        { key: "ABC-2", role: "fe", assigneeName: "Quinn", hours: 5, status: "In Progress" },
        { key: "ABC-3", role: "android", assigneeName: "", hours: 2, status: "Done" },
        { key: "ABC-1", role: "be", assigneeName: "Jordan", hours: 8, status: "Ready for Testing" },
      ]),
    );

    expect(chips.map((chip) => chip.label)).toEqual([
      "BE · Ready for Testing",
      "FE · In Progress",
      "AND · Done",
      "iOS · To Do",
    ]);
    expect(chips[0].title).toBe("ABC-1 · BE · Jordan · Ready for Testing");
    expect(chips[2].title).toBe("ABC-3 · AND · Done");
  });

  it("marks unknown statuses and tells the user to pull", () => {
    const [chip] = buildSubtaskStatusChips(
      withSubtasks([{ key: "ABC-9", role: "be", assigneeName: "Jordan", hours: 1 }]),
    );

    expect(chip.status).toBeNull();
    expect(chip.label).toBe("BE · ?");
    expect(chip.title).toBe("ABC-9 · BE · Jordan · Status unknown — pull from Jira to refresh");
  });

  it("lists other sub-tasks after the role ones, in Jira order, marked as not counted", () => {
    const task = {
      jira: {
        parentIssueKey: "ABC-1",
        lastPushedAt: null,
        subtasks: [{ key: "ABC-2", role: "be" as const, assigneeName: "Jordan", hours: 8, status: "To Do" }],
        otherSubtasks: [
          { key: "ABC-5", summary: "[QC] Test cases", status: "In Progress" },
          { key: "ABC-6", summary: "Design review for the pricing page" },
        ],
      },
    };
    const chips = buildSubtaskStatusChips(task);

    expect(chips.map((chip) => chip.label)).toEqual(["BE · To Do", "QC · In Progress", "Design review for… · ?"]);
    expect(chips[1]).toMatchObject({ key: "ABC-5", other: true });
    expect(chips[1].title).toBe("ABC-5 · [QC] Test cases · In Progress · Not counted in hours");
    expect(chips[0].other).toBeUndefined();
    expect(countJiraSubtasks(task)).toBe(3);
    expect(countJiraSubtasks({})).toBe(0);
  });
});
