import { describe, expect, it } from "vitest";
import {
  matchAllRoleSubtasksFromSummaries,
  mergeDiscoveredIntoJiraMeta,
} from "./discoverSubtasks";

describe("matchAllRoleSubtasksFromSummaries", () => {
  it("keeps every role-prefixed subtask including multiple BEs", () => {
    expect(
      matchAllRoleSubtasksFromSummaries([
        { key: "ABC-1", summary: "[FE] Pricing Engine" },
        { key: "ABC-2", summary: "[BE] Pricing Engine — Morgan" },
        { key: "ABC-3", summary: "[BE] Pricing Engine — parker" },
        { key: "ABC-4", summary: "QC only" },
      ]),
    ).toEqual({
      fe: ["ABC-1"],
      be: ["ABC-2", "ABC-3"],
      android: [],
      ios: [],
    });
  });
});

describe("mergeDiscoveredIntoJiraMeta", () => {
  it("merges discovered keys into planner metadata", () => {
    const meta = mergeDiscoveredIntoJiraMeta(
      "ABC-100",
      {
        storyName: "Pricing Engine",
        feDevs: ["Jordan"],
        beDevs: ["Morgan"],
        androidDevs: ["Avery"],
        iosDevs: ["Linden"],
        needsIos: true,
        feHours: 6,
        beHours: 8,
        androidHours: 5,
        iosHours: 4,
      },
      undefined,
      { feKey: "ABC-201", beKey: "ABC-202", androidKey: "ABC-203", iosKey: "ABC-204" },
    );
    expect(meta.subtasks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: "fe", key: "ABC-201" }),
        expect.objectContaining({ role: "be", key: "ABC-202" }),
        expect.objectContaining({ role: "android", key: "ABC-203" }),
        expect.objectContaining({ role: "ios", key: "ABC-204" }),
      ]),
    );
  });

  it("keeps multiple BE keys instead of overwriting the first", () => {
    const meta = mergeDiscoveredIntoJiraMeta(
      "ABC-100",
      {
        storyName: "Pricing Engine",
        feDevs: [],
        beDevs: ["Morgan", "parker"],
        androidDevs: [],
        iosDevs: [],
        needsIos: false,
        feHours: 0,
        beHours: 10,
        androidHours: 0,
        iosHours: 0,
      },
      undefined,
      { fe: [], be: ["ABC-11", "ABC-13"], android: [], ios: [] },
    );
    expect(meta.subtasks.filter((item) => item.role === "be")).toEqual([
      expect.objectContaining({ key: "ABC-11", assigneeName: "Morgan" }),
      expect.objectContaining({ key: "ABC-13", assigneeName: "parker" }),
    ]);
  });
});
