/** Tests for the short "Needs push" hover texts. */
import { describe, expect, it } from "vitest";
import type { JiraPendingChange } from "@/lib/tracker/shared";
import { formatNeedsPushRowHint, formatNeedsPushToolbarHint, summarizePendingKinds } from "./needsPushHint";

const change = (field: JiraPendingChange["field"], label: string, from: string, to: string): JiraPendingChange => ({
  field,
  label,
  from,
  to,
});

const status = change("status", "Status", "To Do", "In Progress");
const beHours = change("beHours", "BE hours", "4h", "6h");
const feHours = change("feHours", "FE hours", "2h", "3h");
const beDevs = change("beDevs", "BE developers", "Dev A", "Dev B");

describe("summarizePendingKinds", () => {
  it("counts each kind once per story, status first", () => {
    expect(summarizePendingKinds([[beHours, feHours, status], [beDevs], [status]])).toBe("status on 2, hours on 1, people on 1");
  });
});

describe("formatNeedsPushToolbarHint", () => {
  it("is empty when nothing needs a push", () => {
    expect(formatNeedsPushToolbarHint([], false)).toBe("");
  });

  it("gives one summary line, three names and the rest as a count", () => {
    const stories = ["ABC-1", "ABC-2", "ABC-3", "ABC-4"].map((name) => ({ name, changes: [status] }));
    const lines = formatNeedsPushToolbarHint(stories, false).split("\n");
    expect(lines).toEqual([
      "4 stories changed since the last Jira sync: status on 4.",
      "ABC-1, ABC-2, ABC-3 +1 more",
      "Click to show only these. To push: select them → Actions → Push to Jira.",
    ]);
  });

  it("says how to turn the filter off when it is on", () => {
    const hint = formatNeedsPushToolbarHint([{ name: "ABC-1", changes: [beHours] }], true);
    expect(hint).toContain("1 story changed since the last Jira sync: hours on 1.");
    expect(hint.endsWith("Click to turn this filter off.")).toBe(true);
  });

  it("shortens long story names", () => {
    const hint = formatNeedsPushToolbarHint([{ name: "x".repeat(80), changes: [status] }], false);
    expect(hint.split("\n")[1]).toHaveLength(30);
  });
});

describe("formatNeedsPushRowHint", () => {
  it("lists up to three changes, then a count", () => {
    const lines = formatNeedsPushRowHint([status, beHours, feHours, beDevs], "01 Oct 13:20", true).split("\n");
    expect(lines).toEqual([
      "Needs push: 4 changes Jira doesn't have (last synced 01 Oct 13:20).",
      "Status: To Do → In Progress",
      "BE hours: 4h → 6h",
      "FE hours: 2h → 3h",
      "+1 more",
      "Click to push this story.",
    ]);
  });

  it("tells viewers who cannot push that an editor can", () => {
    expect(formatNeedsPushRowHint([status], null, false)).toBe(
      "Needs push: 1 change Jira doesn't have.\nStatus: To Do → In Progress\nAn editor can push it.",
    );
  });
});
