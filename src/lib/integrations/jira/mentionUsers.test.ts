import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./userSearch", () => ({ searchJiraUsers: vi.fn() }));

import { rosterMentionSuggestions, suggestMentionUsers } from "./mentionUsers";
import { searchJiraUsers } from "./userSearch";
import { JiraApiError } from "./jiraErrors";

const credentials = { siteUrl: "https://example.atlassian.net", email: "me@example.com", apiToken: "token" };
const assigneeMap = { "Jordan Reed": "acc-jordan", "Morgan Quinn": "acc-morgan", "No Account": "" };
const searchMock = vi.mocked(searchJiraUsers);

beforeEach(() => {
  searchMock.mockReset();
});

describe("rosterMentionSuggestions", () => {
  it("filters roster names case-insensitively and skips people without a Jira account", () => {
    expect(rosterMentionSuggestions(assigneeMap, "quinn")).toEqual([
      { accountId: "acc-morgan", displayName: "Morgan Quinn", onRoster: true },
    ]);
    expect(rosterMentionSuggestions(assigneeMap, "").map((person) => person.displayName)).toEqual([
      "Jordan Reed",
      "Morgan Quinn",
    ]);
  });
});

describe("suggestMentionUsers", () => {
  it("does not call Jira for queries shorter than 2 characters", async () => {
    const result = await suggestMentionUsers(credentials, { assigneeMap }, "j");
    expect(searchMock).not.toHaveBeenCalled();
    expect(result.map((person) => person.accountId)).toEqual(["acc-jordan"]);
  });

  it("lists roster first, then Jira users not already on the roster", async () => {
    searchMock.mockResolvedValue([
      { accountId: "acc-jordan", displayName: "Jordan Reed" },
      { accountId: "acc-jordana", displayName: "Jordana Park" },
    ]);
    const result = await suggestMentionUsers(credentials, { assigneeMap }, "jor");
    expect(result).toEqual([
      { accountId: "acc-jordan", displayName: "Jordan Reed", onRoster: true },
      { accountId: "acc-jordana", displayName: "Jordana Park", onRoster: false },
    ]);
  });

  it("caps the list at 10 people", async () => {
    searchMock.mockResolvedValue(
      Array.from({ length: 30 }, (_, index) => ({ accountId: `acc-${index}`, displayName: `Person ${index}` })),
    );
    expect(await suggestMentionUsers(credentials, { assigneeMap }, "person")).toHaveLength(10);
  });

  it("keeps roster matches when the Jira search fails, and throws when there are none", async () => {
    searchMock.mockRejectedValue(new JiraApiError("Jira down", 503));
    expect((await suggestMentionUsers(credentials, { assigneeMap }, "jordan")).map((p) => p.accountId)).toEqual([
      "acc-jordan",
    ]);
    await expect(suggestMentionUsers(credentials, { assigneeMap }, "zz")).rejects.toMatchObject({ status: 503 });
  });
});
