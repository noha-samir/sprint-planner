/** Tests for the check before Push: what Jira would refuse, read only. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "@/lib/scheduler/types";
import * as client from "./client";
import * as jiraSearch from "./jiraSearch";
import { readIssueTypeStatuses } from "./projectStatuses";
import { checkPushProblems } from "./pushCheck";
import { defaultSquadJiraConfig } from "./types";

vi.mock("@/lib/authz/sessionJiraCredentials", () => ({
  requireJiraApiCredentials: vi.fn(async () => ({ siteUrl: "https://e.atlassian.net", email: "a@example.com", apiToken: "x" })),
}));
vi.mock("./projectStatuses", () => ({ readIssueTypeStatuses: vi.fn(async () => null) }));

const task = (status: string): Task =>
  ({ id: "t1", storyName: "Checkout", storyLink: "ABC-1", status, jira: { parentIssueKey: "ABC-1", lastPushedAt: null, subtasks: [] } }) as unknown as Task;

const subtask = (key: string, status: string) => ({
  key,
  fields: { summary: `[BE] ${key}`, status: { name: status }, issuetype: { name: "Sub-task" } },
});

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(readIssueTypeStatuses).mockResolvedValue(null);
});

describe("checkPushProblems", () => {
  it("finds nothing when every move has a first step", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Testing");
    vi.spyOn(jiraSearch, "searchJqlIssues").mockResolvedValue([subtask("ABC-2", "Ready for Testing")] as never);
    vi.spyOn(client, "listJiraIssueTransitions").mockImplementation(async (_c, key) =>
      key === "ABC-1"
        ? [{ id: "1", name: "Ship", toStatusName: "Production" }]
        : [{ id: "2", name: "Ship", toStatusName: "Production" }],
    );
    expect(await checkPushProblems(task("Production"), defaultSquadJiraConfig())).toEqual([]);
  });

  it("lists a story Jira offers no way for, and a Blocked sub-task that can't reach Done", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Ready for Review");
    vi.spyOn(jiraSearch, "searchJqlIssues").mockResolvedValue([
      subtask("ABC-2", "Blocked"),
      subtask("ABC-3", "Done"),
    ] as never);
    vi.spyOn(client, "listJiraIssueTransitions").mockImplementation(async (_c, key) =>
      key === "ABC-1" ? [{ id: "1", name: "Back", toStatusName: "To Do" }] : [{ id: "2", name: "Close", toStatusName: "Closed" }],
    );
    const problems = await checkPushProblems(task("Production"), defaultSquadJiraConfig());
    expect(problems.map((problem) => [problem.issueKey, problem.fromStatus, problem.toStatus])).toEqual([
      ["ABC-1", "Ready for Review", "Production"],
      ["ABC-2", "Blocked", "Done"],
    ]);
    expect(problems[1].reason).toContain("This sub-task is Blocked.");
    expect(problems[0].available).toEqual(["To Do"]);
  });

  it("checks sub-tasks against Production when their workflow has no Done", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Production");
    vi.spyOn(jiraSearch, "searchJqlIssues").mockResolvedValue([subtask("ABC-2", "Production")] as never);
    vi.mocked(readIssueTypeStatuses).mockResolvedValue(new Map([["sub-task", new Set(["to do", "production", "closed"])]]));
    const transitions = vi.spyOn(client, "listJiraIssueTransitions");
    expect(await checkPushProblems(task("Production"), defaultSquadJiraConfig())).toEqual([]);
    expect(transitions).not.toHaveBeenCalled();
  });
});
