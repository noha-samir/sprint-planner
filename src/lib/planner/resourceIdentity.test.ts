import { describe, expect, it } from "vitest";
import {
  coerceAssigneeNamesToRoster,
  jiraQcOutsideSquad,
  coerceAssigneesForRole,
  formatSubtaskAssigneesOutsideRole,
  isBlockedEngineeringAssignee,
  subtaskAssigneesOutsideRole,
  matchPlannerPerson,
  matchResourceByAssigneeLabel,
  resourceDisplayName,
} from "./resourceIdentity";
import type { Resource, Task } from "@/lib/scheduler/types";

const resources: Resource[] = [
  { name: "Alex Rivera", type: "BE" },
  { name: "Riley Chen", type: "QC" },
  { name: "Sam Lee", type: "FE" },
];

describe("resourceIdentity", () => {
  it("uses roster name for display (Jira name)", () => {
    expect(resourceDisplayName(resources[0])).toBe("Alex Rivera");
    expect(resourceDisplayName(resources[1])).toBe("Riley Chen");
  });

  it("matches Jira full names onto roster names", () => {
    expect(matchPlannerPerson("Alex Rivera", resources)?.name).toBe("Alex Rivera");
    expect(matchPlannerPerson("Riley Chen", resources)?.name).toBe("Riley Chen");
  });

  it("coerces orphan assignee labels onto the roster", () => {
    expect(coerceAssigneeNamesToRoster(["Alex Rivera", "Someone"], resources)).toEqual([
      "Alex Rivera",
      "Someone",
    ]);
  });

  it("strips roster PMs from engineering role slots", () => {
    const roster: Resource[] = [
      ...resources,
      { name: "Morgan Price", type: "PM" },
      { name: "Taylor", type: "PM" },
    ];
    expect(
      coerceAssigneesForRole(["Morgan Price", "Sam Lee", "Taylor"], roster, ["FE"]),
    ).toEqual(["Sam Lee"]);
    expect(isBlockedEngineeringAssignee("Morgan Price", roster)).toBe(true);
  });

  it("only blocks people the roster types as PM (no hard-coded names)", () => {
    expect(isBlockedEngineeringAssignee("Morgan Price", [{ name: "Morgan Price", type: "FE" }])).toBe(false);
    expect(isBlockedEngineeringAssignee("Unknown Person", resources)).toBe(false);
  });

  it("matchResourceByAssigneeLabel finds resources by name", () => {
    expect(matchResourceByAssigneeLabel("Sam Lee", resources)?.name).toBe("Sam Lee");
  });
});

describe("subtaskAssigneesOutsideRole", () => {
  const roster: Resource[] = [
    { name: "Parker Quinn", type: "BE" },
    { name: "Avery Chen", type: "OtherSquad" },
  ];
  const jira = (subtasks: Array<{ role: "fe" | "be" | "android" | "ios"; assigneeName: string }>) => ({
    parentIssueKey: "XYZ-1",
    lastPushedAt: null,
    lastPulledAt: null,
    subtasks: subtasks.map((row, index) => ({ key: `XYZ-${index + 2}`, hours: 2, ...row })),
  });

  it("lists an Other squad dev on a BE subtask, once, with a readable warning", () => {
    const skipped = subtaskAssigneesOutsideRole(
      {
        issueType: "Story",
        jira: jira([
          { role: "be", assigneeName: "Parker Quinn" },
          { role: "be", assigneeName: "Avery Chen" },
          { role: "be", assigneeName: "Avery Chen" },
        ]),
      },
      roster,
    );
    expect(skipped).toEqual([{ name: "Avery Chen", role: "be", type: "OtherSquad" }]);
    expect(formatSubtaskAssigneesOutsideRole(skipped)).toEqual([
      "Avery Chen (Other squad) has a BE subtask in Jira — not added to BE",
    ]);
  });

  it("ignores people not on the roster and Technical Tasks", () => {
    expect(
      subtaskAssigneesOutsideRole({ issueType: "Story", jira: jira([{ role: "be", assigneeName: "Unknown Dev" }]) }, roster),
    ).toEqual([]);
    expect(
      subtaskAssigneesOutsideRole(
        { issueType: "Technical Task", jira: jira([{ role: "be", assigneeName: "Avery Chen" }]) },
        roster,
      ),
    ).toEqual([]);
  });
});

describe("subtaskAssigneesOutsideRole", () => {
  const roster: Resource[] = [
    { name: "Parker Quinn", type: "BE" },
    { name: "Avery Chen", type: "OtherSquad" },
  ];
  const jira = (issueType: string) => ({
    issueType,
    jira: {
      parentIssueKey: "XYZ-1",
      lastPushedAt: null,
      lastPulledAt: null,
      subtasks: [
        { key: "XYZ-2", role: "be" as const, assigneeName: "Parker Quinn", hours: 6 },
        { key: "XYZ-3", role: "be" as const, assigneeName: "Avery Chen", hours: 5 },
        { key: "XYZ-4", role: "be" as const, assigneeName: "Avery Chen", hours: 1 },
        { key: "XYZ-5", role: "fe" as const, assigneeName: "Not On Roster", hours: 2 },
      ],
    },
  });

  it("lists roster people the role does not allow, once per role", () => {
    const skipped = subtaskAssigneesOutsideRole(jira("Story"), roster);
    expect(skipped).toEqual([{ name: "Avery Chen", role: "be", type: "OtherSquad" }]);
    expect(formatSubtaskAssigneesOutsideRole(skipped)).toEqual([
      "Avery Chen (Other squad) has a BE subtask in Jira — not added to BE",
    ]);
  });

  it("skips Technical Tasks, which never keep FE/BE people", () => {
    expect(subtaskAssigneesOutsideRole(jira("Technical Task"), roster)).toEqual([]);
  });
});

describe("jiraQcOutsideSquad", () => {
  const people = [{ name: "Tester D", type: "QC" }] as Resource[];
  const withJiraQc = (qcEngineer: string, qcs: string[] = []) =>
    ({
      qcs,
      jira: { parentIssueKey: "ABC-1", lastPushedAt: null, subtasks: [], syncedFields: { qcEngineer } },
    }) as unknown as Pick<Task, "jira" | "qcs">;

  it("names a Jira QC who is not one of this squad's people", () => {
    expect(jiraQcOutsideSquad(withJiraQc("Tester Z"), people)).toBe("Tester Z");
  });

  it("is null when Jira has no QC, the QC is on the roster, or already on the story", () => {
    expect(jiraQcOutsideSquad(withJiraQc(""), people)).toBeNull();
    expect(jiraQcOutsideSquad(withJiraQc("Tester D"), people)).toBeNull();
    expect(jiraQcOutsideSquad(withJiraQc("Tester Z", ["Tester Z"]), people)).toBeNull();
    expect(jiraQcOutsideSquad({ qcs: [] }, people)).toBeNull();
  });
});
