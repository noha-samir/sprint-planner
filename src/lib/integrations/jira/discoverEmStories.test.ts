import { describe, expect, it, vi } from "vitest";
import {
  buildEmAssignedBacklogJql,
  buildEmStoryDiscoveryJql,
  discoverEmStoriesFromJira,
  EM_CARRYOVER_OPEN_STATUSES,
  emAssignedBacklogClause,
  emSprintAwareStoryClause,
  existingIssueKeySet,
} from "./discoverEmStories";
import { jqlFieldRef, quoteJql } from "./jiraSearch";
import { defaultSquadJiraConfig } from "./types";

const sprintAwareClause = emSprintAwareStoryClause();

describe("jqlFieldRef", () => {
  it("maps customfield ids and names", () => {
    expect(jqlFieldRef("customfield_10123")).toBe("cf[10123]");
    expect(jqlFieldRef("10123")).toBe("cf[10123]");
    expect(jqlFieldRef("Engineering Manager")).toBe('"Engineering Manager"');
    expect(jqlFieldRef("")).toBeNull();
  });
});

describe("existingIssueKeySet", () => {
  it("collects keys from browse URLs and raw keys", () => {
    expect(
      existingIssueKeySet([
        "https://example.atlassian.net/browse/ABC-1",
        "ABC-2",
        "",
        "not-a-key",
      ]),
    ).toEqual(new Set(["ABC-1", "ABC-2"]));
  });
});

describe("emSprintAwareStoryClause", () => {
  it("includes the current open sprint without an open-status filter", () => {
    const currentSprintSide = sprintAwareClause.slice(0, sprintAwareClause.indexOf(" OR "));
    expect(currentSprintSide).toContain("sprint in openSprints()");
    expect(currentSprintSide).not.toContain("status in");
  });

  it("limits closed-sprint leftovers to the open engineering statuses", () => {
    expect(sprintAwareClause).toContain("sprint in closedSprints()");
    for (const status of EM_CARRYOVER_OPEN_STATUSES) {
      expect(sprintAwareClause).toContain(quoteJql(status));
    }
    expect(sprintAwareClause).not.toContain(quoteJql("Production"));
    expect(sprintAwareClause).not.toContain(quoteJql("Done"));
    expect(sprintAwareClause).not.toContain(quoteJql("In Design"));
    expect(sprintAwareClause).not.toContain(quoteJql("Closed"));
    expect(sprintAwareClause).not.toContain(quoteJql("Cancelled"));
  });
});

describe("buildEmStoryDiscoveryJql", () => {
  it("returns null without project or when Squad config is incomplete", () => {
    expect(
      buildEmStoryDiscoveryJql({
        projectKey: "",
        squadFieldId: "customfield_10001",
        squadOptionId: "10001",
      }),
    ).toBeNull();
    expect(
      buildEmStoryDiscoveryJql({
        projectKey: "ABC",
        squadFieldId: "",
        squadOptionId: "",
      }),
    ).toBeNull();
    expect(
      buildEmStoryDiscoveryJql({
        projectKey: "ABC",
        squadFieldId: "customfield_10001",
        squadOptionId: "",
      }),
    ).toBeNull();
  });

  it("adds squad stories with no sprint only when they are assigned to the EM", () => {
    expect(emAssignedBacklogClause("")).toBeNull();
    expect(emAssignedBacklogClause("em-1")).toContain("sprint is EMPTY");
    expect(emAssignedBacklogClause("em-1")).toContain('assignee = "em-1"');
    expect(emAssignedBacklogClause("em-1")).toContain(quoteJql("Ready for Development"));
    expect(
      buildEmAssignedBacklogJql({
        projectKey: "ABC",
        squadFieldId: "customfield_10001",
        squadOptionId: "10001",
        emAccountId: "em-1",
      }),
    ).toContain("sprint is EMPTY AND assignee = \"em-1\"");
    expect(
      buildEmAssignedBacklogJql({
        projectKey: "ABC",
        squadFieldId: "customfield_10001",
        squadOptionId: "10001",
      }),
    ).toBeNull();
  });

  it("filters by squad option only", () => {
    expect(
      buildEmStoryDiscoveryJql({
        projectKey: "abc",
        squadFieldId: "customfield_10001",
        squadOptionId: "10001",
      }),
    ).toBe(
      `project = "ABC" AND issuetype not in subTaskIssueTypes() AND issuetype != Epic AND status != Discoped AND ${sprintAwareClause} AND cf[10001] = "10001" ORDER BY key ASC`,
    );
  });
});

describe("discoverEmStoriesFromJira", () => {
  it("skips keys already on the dashboard and subtask issue types", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          issues: [
            { key: "ABC-1", fields: { summary: "Already here" } },
            { key: "ABC-2", fields: { summary: "New story", issuetype: { subtask: false } } },
            { key: "ABC-3", fields: { summary: "Child", issuetype: { subtask: true } } },
          ],
        }),
      })),
    );
    const config = defaultSquadJiraConfig();
    config.projectKey = "ABC";
    config.subtaskSquadFieldId = "customfield_10001";
    config.subtaskSquadOptionId = "10001";
    const result = await discoverEmStoriesFromJira(
      { siteUrl: "https://example.atlassian.net", email: "a@b.co", apiToken: "x" },
      config,
      new Set(["ABC-1"]),
    );
    expect(result.stories.map((story) => story.key)).toEqual(["ABC-2"]);
    const calls = vi.mocked(fetch).mock.calls;
    expect(calls).toHaveLength(1);
    expect(result.stories).toEqual([
      {
        key: "ABC-2",
        summary: "New story",
        storyLink: "https://example.atlassian.net/browse/ABC-2",
        issueType: undefined,
        assigneeAccountId: null,
        estimateSeconds: null,
      },
    ]);
    vi.unstubAllGlobals();
  });

  it("adds a squad story with no sprint when the assignee is the EM", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { jql?: string };
        const issues = body.jql?.includes("sprint is EMPTY")
          ? [{ key: "ABC-9", fields: { summary: "Backlog", issuetype: { subtask: false }, assignee: { accountId: "em-1" } } }]
          : [{ key: "ABC-2", fields: { summary: "In sprint", issuetype: { subtask: false } } }];
        return { ok: true, json: async () => ({ issues }) };
      }),
    );
    const config = defaultSquadJiraConfig();
    config.projectKey = "ABC";
    config.subtaskSquadFieldId = "customfield_10001";
    config.subtaskSquadOptionId = "10001";
    const result = await discoverEmStoriesFromJira(
      { siteUrl: "https://example.atlassian.net", email: "a@b.co", apiToken: "x" },
      config,
      new Set(),
      "em-1",
    );
    expect(result.stories.map((story) => story.key)).toEqual(["ABC-2", "ABC-9"]);
    vi.unstubAllGlobals();
  });

  it("reads every page Jira has: no 200-story cap, new stories after the 200th are found", async () => {
    // 350 matching stories in 4 pages; the first 300 are already on the board.
    const all = Array.from({ length: 350 }, (_, index) => ({
      key: `ABC-${index + 1}`,
      fields: { summary: `Story ${index + 1}`, issuetype: { subtask: false } },
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { nextPageToken?: string };
        const start = Number(body.nextPageToken ?? 0);
        const next = start + 100 < all.length ? String(start + 100) : undefined;
        return { ok: true, json: async () => ({ issues: all.slice(start, start + 100), nextPageToken: next }) };
      }),
    );
    const config = defaultSquadJiraConfig();
    config.projectKey = "ABC";
    config.subtaskSquadFieldId = "customfield_10001";
    config.subtaskSquadOptionId = "10001";
    const onBoard = new Set(all.slice(0, 300).map((issue) => issue.key));
    const result = await discoverEmStoriesFromJira(
      { siteUrl: "https://example.atlassian.net", email: "a@b.co", apiToken: "x" },
      config,
      onBoard,
    );
    expect(result.stories).toHaveLength(50);
    expect(result.stories[0].key).toBe("ABC-301");
    expect(result.stories[49].key).toBe("ABC-350");
    expect(result).not.toHaveProperty("truncated");
    expect(vi.mocked(fetch).mock.calls).toHaveLength(4);
    vi.unstubAllGlobals();
  });
});
