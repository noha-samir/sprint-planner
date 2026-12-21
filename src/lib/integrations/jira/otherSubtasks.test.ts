/** Tests for keeping and labelling Jira sub-tasks that have no role tag. */
import { describe, expect, it } from "vitest";
import { otherSubtasksFromChildren } from "./discoverSubtasks";
import { MAX_OTHER_SUBTASKS, normalizeOtherSubtasks, otherSubtaskShortLabel } from "./otherSubtasks";

describe("normalizeOtherSubtasks", () => {
  it("returns undefined for a value that is not a list (left out by an older client)", () => {
    expect(normalizeOtherSubtasks(undefined)).toBeUndefined();
    expect(normalizeOtherSubtasks(null)).toBeUndefined();
    expect(normalizeOtherSubtasks({ key: "ABC-1" })).toBeUndefined();
  });

  it("keeps entries with a key, trims text and drops duplicates and blank statuses", () => {
    expect(
      normalizeOtherSubtasks([
        { key: " ABC-1 ", summary: " Design review ", status: " To Do " },
        { key: "ABC-1", summary: "Duplicate" },
        { key: "", summary: "No key" },
        "ABC-2",
        { key: "ABC-3", summary: 7, status: "  " },
      ]),
    ).toEqual([
      { key: "ABC-1", summary: "Design review", status: "To Do" },
      { key: "ABC-3", summary: "" },
    ]);
  });

  it("caps the list", () => {
    const many = Array.from({ length: MAX_OTHER_SUBTASKS + 5 }, (_, index) => ({ key: `ABC-${index}`, summary: "" }));
    expect(normalizeOtherSubtasks(many)).toHaveLength(MAX_OTHER_SUBTASKS);
  });
});

describe("otherSubtaskShortLabel", () => {
  it("uses the leading tag, else the start of the summary, else the key", () => {
    expect(otherSubtaskShortLabel({ key: "ABC-1", summary: "[QC] Test cases" })).toBe("QC");
    expect(otherSubtaskShortLabel({ key: "ABC-2", summary: "Short task" })).toBe("Short task");
    expect(otherSubtaskShortLabel({ key: "ABC-3", summary: "A much longer sub-task title" })).toBe("A much longer sub…");
    expect(otherSubtaskShortLabel({ key: "ABC-4", summary: "" })).toBe("ABC-4");
  });
});

describe("otherSubtasksFromChildren", () => {
  it("keeps children without an [FE]/[BE]/[Android]/[IOS]/[MO] tag, in Jira order, minus skipped keys", () => {
    const children = [
      { key: "ABC-10", summary: "[FE] Page" },
      { key: "ABC-11", summary: "[QC] Test cases", status: "To Do" },
      { key: "ABC-12", summary: "[MO] Page" },
      { key: "ABC-13", summary: "Design review" },
      { key: "ABC-14", summary: "Copy review" },
    ];
    expect(otherSubtasksFromChildren(children, ["ABC-14"])).toEqual([
      { key: "ABC-11", summary: "[QC] Test cases", status: "To Do" },
      { key: "ABC-13", summary: "Design review" },
    ]);
  });
});
