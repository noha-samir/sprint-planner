/** Tests for the Squad-field check of board stories. */
import { describe, expect, it, vi } from "vitest";
import { findOtherSquadStories } from "./storySquads";
import { searchJqlIssues } from "./jiraSearch";

vi.mock("./jiraSearch", async () => {
  const actual = await vi.importActual<typeof import("./jiraSearch")>("./jiraSearch");
  return { ...actual, searchJqlIssues: vi.fn() };
});

const credentials = { siteUrl: "https://test.atlassian.net", email: "a@b.co", apiToken: "x" };
const config = { subtaskSquadFieldId: "customfield_100", subtaskSquadOptionId: "5" };

describe("findOtherSquadStories", () => {
  it("reads only the Squad field and maps each key to the other squad (null for this squad)", async () => {
    vi.mocked(searchJqlIssues).mockResolvedValueOnce([
      { key: "ABC-1", fields: { customfield_100: { id: "7", value: "Squad B" } } },
      { key: "ABC-2", fields: { customfield_100: { id: "5", value: "Squad A" } } },
    ] as never);
    const result = await findOtherSquadStories(credentials, config, ["https://example.com/browse/abc-1", "ABC-2", "ABC-1"]);
    expect(result).toEqual({ configured: true, otherSquadByKey: { "ABC-1": "Squad B", "ABC-2": null } });
    const [, jql, , options] = vi.mocked(searchJqlIssues).mock.calls[0];
    expect(jql).toContain("ABC-1");
    expect(options).toEqual({ fields: ["customfield_100"] });
  });

  it("checks nothing when the squad has no Squad field or option set up", async () => {
    vi.mocked(searchJqlIssues).mockClear();
    expect(await findOtherSquadStories(credentials, { ...config, subtaskSquadOptionId: "" }, ["ABC-1"])).toEqual({
      configured: false,
      otherSquadByKey: {},
    });
    expect(searchJqlIssues).not.toHaveBeenCalled();
  });

  it("returns null when the Jira search fails", async () => {
    vi.mocked(searchJqlIssues).mockResolvedValueOnce(null as never);
    expect(await findOtherSquadStories(credentials, config, ["ABC-1"])).toBeNull();
  });
});
