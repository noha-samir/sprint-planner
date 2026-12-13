import { describe, expect, it, vi } from "vitest";

const agileFetch = vi.hoisted(() => vi.fn());

vi.mock("./client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./client")>()),
  jiraAgileFetch: agileFetch,
}));

import { moveJiraIssuesToSprint } from "./jiraSprintRemote";

const credentials = { siteUrl: "https://example.atlassian.net", email: "a@example.com", apiToken: "t" };

describe("moveJiraIssuesToSprint", () => {
  it("moves several issues in one Jira call", async () => {
    agileFetch.mockResolvedValue(new Response(null, { status: 204 }));
    await moveJiraIssuesToSprint(credentials, 7, ["ABC-1", "ABC-2"]);
    expect(agileFetch).toHaveBeenCalledTimes(1);
    expect(agileFetch).toHaveBeenCalledWith(credentials, "/sprint/7/issue", {
      method: "POST",
      body: JSON.stringify({ issues: ["ABC-1", "ABC-2"] }),
    });
  });

  it("throws a Jira error when the batch is rejected", async () => {
    agileFetch.mockResolvedValue(new Response("nope", { status: 400 }));
    await expect(moveJiraIssuesToSprint(credentials, 7, ["ABC-1", "ABC-2"])).rejects.toThrow();
  });
});
