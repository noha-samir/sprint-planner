import { beforeEach, describe, expect, it, vi } from "vitest";

const findAccounts = vi.fn();
const updateUsers = vi.fn();
const upsertJiraAccount = vi.fn();
const requireJiraApiCredentials = vi.fn();
const fetchJiraUserByAccountId = vi.fn();
const searchJiraUsers = vi.fn();
const invalidateAccessRegistryCache = vi.fn();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    jiraAccount: { findMany: (...args: unknown[]) => findAccounts(...args) },
    user: { updateMany: (...args: unknown[]) => updateUsers(...args) },
  },
}));

vi.mock("./registry", () => ({
  invalidateAccessRegistryCache: (...args: unknown[]) => invalidateAccessRegistryCache(...args),
}));

vi.mock("@/lib/authz/jiraAccountsStore", () => ({
  upsertJiraAccount: (...args: unknown[]) => upsertJiraAccount(...args),
}));

vi.mock("@/lib/authz/sessionJiraCredentials", () => ({
  requireJiraApiCredentials: (...args: unknown[]) => requireJiraApiCredentials(...args),
}));

vi.mock("@/lib/integrations/jira/userSearch", () => ({
  fetchJiraUserByAccountId: (...args: unknown[]) => fetchJiraUserByAccountId(...args),
  searchJiraUsers: (...args: unknown[]) => searchJiraUsers(...args),
}));

import { jiraAccountIdFromLink, jiraLinkedEmailSet, linkAccessEmailToJira } from "./linkAccessEmail";

describe("jiraAccountIdFromLink", () => {
  it("reads a people URL, a profile URL, and a raw account id", () => {
    expect(jiraAccountIdFromLink("https://bostateam.atlassian.net/jira/people/712020:abc")).toBe("712020:abc");
    expect(
      jiraAccountIdFromLink("https://bostateam.atlassian.net/secure/ViewProfile.jspa?accountId=712020%3Aabc"),
    ).toBe("712020:abc");
    expect(jiraAccountIdFromLink("712020:abc")).toBe("712020:abc");
    expect(jiraAccountIdFromLink("amira.mosa@bosta.co")).toBeNull();
  });
});

describe("jiraLinkedEmailSet", () => {
  beforeEach(() => {
    findAccounts.mockReset();
  });

  it("keeps emails that have an account id", async () => {
    findAccounts.mockResolvedValue([
      { email: "amira.mosa@bosta.co", accountId: "acct-1" },
      { email: "empty@bosta.co", accountId: "  " },
    ]);
    await expect(jiraLinkedEmailSet(["amira.mosa@bosta.co", "empty@bosta.co"])).resolves.toEqual(
      new Set(["amira.mosa@bosta.co"]),
    );
  });
});

describe("linkAccessEmailToJira", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireJiraApiCredentials.mockResolvedValue({
      email: "admin@bosta.co",
      apiToken: "tok",
      siteUrl: "https://bostateam.atlassian.net",
    });
    upsertJiraAccount.mockResolvedValue(undefined);
    updateUsers.mockResolvedValue({ count: 1 });
  });

  it("links the email search result", async () => {
    searchJiraUsers.mockResolvedValue([{ accountId: "acct-1", displayName: "Amira Mosa" }]);
    fetchJiraUserByAccountId.mockResolvedValue({
      accountId: "acct-1",
      displayName: "Amira Mosa",
      email: "amira.mosa@bosta.co",
    });
    await expect(
      linkAccessEmailToJira("amira.mosa@bosta.co", "ventures", null, "admin@bosta.co"),
    ).resolves.toEqual({ accountId: "acct-1", displayName: "Amira Mosa" });
    expect(upsertJiraAccount).toHaveBeenCalledWith("amira.mosa@bosta.co", "acct-1");
    expect(updateUsers).toHaveBeenCalledWith({
      where: { email: "amira.mosa@bosta.co" },
      data: expect.objectContaining({ jiraSyncedAt: expect.any(Date), jiraSyncError: null }),
    });
  });

  it("links a pasted profile when Jira hid the email and marks the user synced", async () => {
    fetchJiraUserByAccountId.mockResolvedValue({
      accountId: "712020:abc",
      displayName: "Abdelrahman Abbas",
      email: null,
    });
    await linkAccessEmailToJira(
      "abdelrahman@bosta.co",
      "ventures",
      "https://bostateam.atlassian.net/jira/people/712020:abc",
      "admin@bosta.co",
    );
    expect(searchJiraUsers).not.toHaveBeenCalled();
    expect(upsertJiraAccount).toHaveBeenCalledWith("abdelrahman@bosta.co", "712020:abc");
    expect(updateUsers).toHaveBeenCalledWith({
      where: { email: "abdelrahman@bosta.co" },
      data: expect.objectContaining({ jiraSyncedAt: expect.any(Date), jiraSyncError: null }),
    });
  });

  it("refuses a link whose Jira email is different", async () => {
    fetchJiraUserByAccountId.mockResolvedValue({
      accountId: "acct-2",
      displayName: "Someone Else",
      email: "other@bosta.co",
    });
    await expect(linkAccessEmailToJira("amira.mosa@bosta.co", "ventures", "acct-2", "admin@bosta.co")).rejects.toThrow(
      /other@bosta.co/,
    );
    expect(upsertJiraAccount).not.toHaveBeenCalled();
  });
});
