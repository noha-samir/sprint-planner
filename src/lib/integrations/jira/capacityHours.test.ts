/** Open-sprint sub-task hours for the Capacity page: the search and the per-person totals. */
import { describe, expect, it } from "vitest";
import { buildCapacitySubtaskJql, sumOpenSprintHours } from "./capacityHours";
import type { SearchJqlIssue } from "./jiraSearch";

const config = {
  projectKey: "abc",
  subtaskSquadFieldId: "customfield_10050",
  subtaskSquadOptionId: "321",
};

const subtask = (
  key: string,
  parentType: string,
  accountId: string | null,
  estimates: { development?: unknown; originalSeconds?: number },
): SearchJqlIssue =>
  ({
    key,
    fields: {
      parent: { key: "ABC-1", fields: { issuetype: { name: parentType } } },
      assignee: accountId ? { accountId } : null,
      timeoriginalestimate: estimates.originalSeconds ?? null,
      ...(estimates.development !== undefined
        ? { customfield_200: estimates.development }
        : {}),
    },
  }) as unknown as SearchJqlIssue;

describe("buildCapacitySubtaskJql", () => {
  it("searches the squad's sub-tasks in the open sprint", () => {
    expect(buildCapacitySubtaskJql(config)).toBe(
      'project = "ABC" AND issuetype in subTaskIssueTypes() AND sprint in openSprints() AND status != Discoped AND cf[10050] = "321"',
    );
  });

  it("is null without a project or Squad field", () => {
    expect(buildCapacitySubtaskJql({ ...config, projectKey: "" })).toBeNull();
    expect(
      buildCapacitySubtaskJql({ ...config, subtaskSquadOptionId: " " }),
    ).toBeNull();
  });
});

describe("sumOpenSprintHours", () => {
  it("adds development estimates per assignee, falling back to the original estimate", () => {
    const result = sumOpenSprintHours(
      [
        subtask("ABC-2", "Story", "acc-1", { development: 6 }),
        subtask("ABC-3", "Technical Story", "acc-1", { originalSeconds: 9000 }),
        subtask("ABC-4", "story", "acc-2", {
          development: "4",
          originalSeconds: 36000,
        }),
        subtask("ABC-5", "Story", null, { originalSeconds: 3600 }),
      ],
      "customfield_200",
    );
    expect(result).toEqual({
      hoursByAccount: { "acc-1": 8.5, "acc-2": 4 },
      unassignedHours: 1,
      subtaskCount: 4,
    });
  });

  it("skips sub-tasks under other parent types, repeats and empty estimates", () => {
    const result = sumOpenSprintHours(
      [
        subtask("ABC-2", "Bug", "acc-1", { development: 6 }),
        subtask("ABC-3", "Story", "acc-1", {}),
        subtask("ABC-3", "Story", "acc-1", { development: 5 }),
      ],
      "",
    );
    expect(result).toEqual({
      hoursByAccount: { "acc-1": 0 },
      unassignedHours: 0,
      subtaskCount: 1,
    });
  });
});
