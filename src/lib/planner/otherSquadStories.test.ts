/** Tests for finding board stories that Jira gives to another squad. */
import { describe, expect, it } from "vitest";
import { boardStoryJiraKey, boardStoryJiraKeys, storiesInOtherSquads } from "./otherSquadStories";

const story = (id: string, storyLink: string, parentIssueKey?: string) => ({
  id,
  storyName: `Story ${id}`,
  storyLink,
  jira: parentIssueKey ? { parentIssueKey, lastPushedAt: null, subtasks: [] } : undefined,
});

describe("boardStoryJiraKey", () => {
  it("reads the key from the link, else from the stored Jira link", () => {
    expect(boardStoryJiraKey(story("1", "https://example.com/browse/abc-1"))).toBe("ABC-1");
    expect(boardStoryJiraKey(story("2", "", "abc-2"))).toBe("ABC-2");
    expect(boardStoryJiraKey(story("3", "not a link"))).toBeNull();
  });
});

describe("boardStoryJiraKeys", () => {
  it("lists each key once", () => {
    expect(boardStoryJiraKeys([story("1", "ABC-1"), story("2", "https://example.com/browse/ABC-1"), story("3", "ABC-2")])).toEqual([
      "ABC-1",
      "ABC-2",
    ]);
  });
});

describe("storiesInOtherSquads", () => {
  it("returns the stories the check put under another squad", () => {
    const tasks = [story("1", "ABC-1"), story("2", "ABC-2"), story("3", "")];
    expect(storiesInOtherSquads(tasks, { "ABC-1": "Squad B", "ABC-2": null })).toEqual([
      { taskId: "1", key: "ABC-1", storyName: "Story 1", squad: "Squad B", link: "" },
    ]);
    // A browse link is kept so the notice can open the ticket.
    const linked = [story("4", "https://jira.example.com/browse/ABC-4")];
    expect(storiesInOtherSquads(linked, { "ABC-4": "Squad B" })[0].link).toBe("https://jira.example.com/browse/ABC-4");
    expect(storiesInOtherSquads(tasks, {})).toEqual([]);
  });
});
