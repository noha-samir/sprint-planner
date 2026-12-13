import { describe, expect, it } from "vitest";
import {
  buildOwnerPeopleMatchSet,
  isOwnerPeopleMatch,
  listOwnerPeopleGroups,
  taskHasAssignedPerson,
  taskMatchesOwnerBuckets,
} from "./ownerPeopleFilter";

const resources = [
  { name: "Jordan Park", nickname: "Jordan", type: "FE" as const },
  { name: "Morgan Lee", nickname: null, type: "BE" as const },
  { name: "Adam Lee", nickname: null, type: "BE" as const },
  { name: "Quinn Adel", nickname: null, type: "QC" as const },
  { name: "Morgan Price", nickname: "Morgan", type: "PM" as const },
  { name: "Guest Dev", nickname: null, type: "OtherSquad" as const },
];

const emptyTask = { beDevs: [], feDevs: [], androidDevs: [], iosDevs: [], qcs: [], productManagers: [] };

describe("listOwnerPeopleGroups", () => {
  it("groups engineers and QC for Team in role order, sorted, skipping empty roles and other squads", () => {
    expect(listOwnerPeopleGroups("team", resources)).toEqual([
      { label: "BE", names: ["Adam Lee", "Morgan Lee"] },
      { label: "FE", names: ["Jordan Park"] },
      { label: "QC", names: ["Quinn Adel"] },
    ]);
  });

  it("lists only PMs for PM", () => {
    expect(listOwnerPeopleGroups("pm", resources)).toEqual([{ label: "PM", names: ["Morgan Price"] }]);
  });
});

describe("taskHasAssignedPerson", () => {
  const syncedFields = {
    storyName: "Story",
    status: "In Progress",
    feHours: 0,
    beHours: 0,
    androidHours: 0,
    iosHours: 0,
    qcHours: 0,
    feDevs: [],
    beDevs: [],
    androidDevs: [],
    iosDevs: [],
    qcEngineer: "",
    productManager: "",
  };
  const linked = (
    overrides: {
      subtasks?: Array<{ key: string; role: "fe" | "be" | "android" | "ios"; assigneeName: string; hours: number }>;
      qcEngineer?: string;
      productManager?: string;
    } = {},
  ) => ({
    parentIssueKey: "VEN-1",
    lastPushedAt: null,
    subtasks: overrides.subtasks ?? [],
    syncedFields: {
      ...syncedFields,
      qcEngineer: overrides.qcEngineer ?? "",
      productManager: overrides.productManager ?? "",
    },
  });

  it("matches the Jira issue's own assignee (Technical Task, Bug, or a Story assigned to them)", () => {
    const matchSet = buildOwnerPeopleMatchSet(["Morgan Lee"], resources);
    expect(taskHasAssignedPerson({ jiraAssigneeName: "morgan lee" }, matchSet)).toBe(true);
    expect(taskHasAssignedPerson({ jiraAssigneeName: "Guest Engineer" }, matchSet)).toBe(false);
    expect(taskHasAssignedPerson({ jiraAssigneeName: null }, matchSet)).toBe(false);
  });

  it("matches a Jira subtask assignee, by nickname too, and any of several picked people", () => {
    const task = {
      jiraAssigneeName: "Engineering Manager",
      jira: linked({ subtasks: [{ key: "VEN-2", role: "fe", assigneeName: "Jordan", hours: 4 }] }),
    };
    expect(taskHasAssignedPerson(task, buildOwnerPeopleMatchSet(["Jordan Park"], resources))).toBe(true);
    expect(taskHasAssignedPerson(task, buildOwnerPeopleMatchSet(["Morgan Lee", "Jordan Park"], resources))).toBe(true);
    expect(taskHasAssignedPerson(task, buildOwnerPeopleMatchSet(["Morgan Lee"], resources))).toBe(false);
  });

  it("matches the QC Engineer and Product Manager fields Jira holds", () => {
    const task = { jira: linked({ qcEngineer: "Quinn Adel", productManager: "Morgan Price" }) };
    expect(taskHasAssignedPerson(task, buildOwnerPeopleMatchSet(["Quinn Adel"], resources))).toBe(true);
    expect(taskHasAssignedPerson(task, buildOwnerPeopleMatchSet(["Morgan Price"], resources))).toBe(true);
  });

  it("ignores planner-only assignments that Jira does not have", () => {
    const plannerOnly = {
      ...emptyTask,
      beDevs: ["Morgan Lee"],
      qcs: ["Quinn Adel"],
      jira: linked(),
    };
    expect(taskHasAssignedPerson(plannerOnly, buildOwnerPeopleMatchSet(["Morgan Lee"], resources))).toBe(false);
    expect(taskHasAssignedPerson(plannerOnly, buildOwnerPeopleMatchSet(["Quinn Adel"], resources))).toBe(false);
    const unlinked = { ...emptyTask, beDevs: ["Morgan Lee"], jiraAssigneeName: null };
    expect(taskHasAssignedPerson(unlinked, buildOwnerPeopleMatchSet(["Morgan Lee"], resources))).toBe(false);
  });
});

describe("taskMatchesOwnerBuckets", () => {
  const row = (isEmStory: boolean, assignee = "") => ({
    isEmStory,
    jiraAssigneeName: assignee,
  });
  const none = new Set<string>();

  it("shows every story when no group is ticked", () => {
    expect(taskMatchesOwnerBuckets(row(true), new Set(), false, none, none)).toBe(true);
    expect(taskMatchesOwnerBuckets(row(false), new Set(), true, none, none)).toBe(true);
  });

  it("unions ticked groups", () => {
    const buckets = new Set<"em" | "team" | "pm">(["em", "pm"]);
    expect(taskMatchesOwnerBuckets(row(true), buckets, false, none, none)).toBe(true);
    expect(taskMatchesOwnerBuckets(row(false), buckets, true, none, none)).toBe(true);
    expect(taskMatchesOwnerBuckets(row(false), buckets, false, none, none)).toBe(false);
  });

  it("keeps Team as the stories that are neither EM nor PM", () => {
    const buckets = new Set<"em" | "team" | "pm">(["team"]);
    expect(taskMatchesOwnerBuckets(row(false), buckets, false, none, none)).toBe(true);
    expect(taskMatchesOwnerBuckets(row(true), buckets, false, none, none)).toBe(false);
    expect(taskMatchesOwnerBuckets(row(false), buckets, true, none, none)).toBe(false);
  });

  it("narrows a group to the picked person's Jira workload", () => {
    const teamPeople = buildOwnerPeopleMatchSet(["Jordan Park"], resources);
    const buckets = new Set<"em" | "team" | "pm">(["team", "em"]);
    expect(taskMatchesOwnerBuckets(row(false, "Jordan"), buckets, false, teamPeople, none)).toBe(true);
    expect(taskMatchesOwnerBuckets(row(true, "Someone else"), buckets, false, teamPeople, none)).toBe(true);
    expect(taskMatchesOwnerBuckets(row(false, "Morgan Lee"), buckets, false, teamPeople, none)).toBe(false);
  });
});

describe("isOwnerPeopleMatch", () => {
  it("is false for everyone when nobody is picked", () => {
    const matchSet = buildOwnerPeopleMatchSet([], resources);
    expect(matchSet.size).toBe(0);
    expect(isOwnerPeopleMatch("Jordan Park", matchSet)).toBe(false);
  });
});
