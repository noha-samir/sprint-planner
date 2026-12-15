import { describe, expect, it } from "vitest";
import {
  matchAllRoleSubtasksFromSummaries,
  mergeDiscoveredIntoJiraMeta,
} from "./discoverSubtasks";

describe("matchAllRoleSubtasksFromSummaries", () => {
  it("keeps every role-prefixed subtask including multiple BEs", () => {
    expect(
      matchAllRoleSubtasksFromSummaries([
        { key: "BR-1", summary: "[FE] Pricing Engine" },
        { key: "BR-2", summary: "[BE] Pricing Engine — Morgan" },
        { key: "BR-3", summary: "[BE] Pricing Engine — parker" },
        { key: "BR-4", summary: "QC only" },
      ]),
    ).toEqual({
      fe: ["BR-1"],
      be: ["BR-2", "BR-3"],
      android: [],
      ios: [],
    });
  });
});

describe("mergeDiscoveredIntoJiraMeta", () => {
  it("merges discovered keys into planner metadata", () => {
    const meta = mergeDiscoveredIntoJiraMeta(
      "BR-100",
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
      { feKey: "BR-201", beKey: "BR-202", androidKey: "BR-203", iosKey: "BR-204" },
    );
    expect(meta.subtasks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: "fe", key: "BR-201" }),
        expect.objectContaining({ role: "be", key: "BR-202" }),
        expect.objectContaining({ role: "android", key: "BR-203" }),
        expect.objectContaining({ role: "ios", key: "BR-204" }),
      ]),
    );
  });

  it("keeps multiple BE keys instead of overwriting the first", () => {
    const meta = mergeDiscoveredIntoJiraMeta(
      "BR-100",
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
      { fe: [], be: ["BR-11", "BR-13"], android: [], ios: [] },
    );
    expect(meta.subtasks.filter((item) => item.role === "be")).toEqual([
      expect.objectContaining({ key: "BR-11", assigneeName: "Morgan" }),
      expect.objectContaining({ key: "BR-13", assigneeName: "parker" }),
    ]);
  });
});
