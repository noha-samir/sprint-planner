import { beforeEach, describe, expect, it, vi } from "vitest";

const findAccounts = vi.fn();
const findHomes = vi.fn();
const findBorrows = vi.fn();
const findMaps = vi.fn();
const requireJiraApiCredentials = vi.fn();
const fetchJiraUserByAccountId = vi.fn();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    jiraAccount: { findMany: (...args: unknown[]) => findAccounts(...args) },
    personHome: { findMany: (...args: unknown[]) => findHomes(...args) },
    personBorrow: { findMany: (...args: unknown[]) => findBorrows(...args) },
    jiraAssigneeMap: { findMany: (...args: unknown[]) => findMaps(...args) },
  },
}));

vi.mock("@/lib/authz/sessionJiraCredentials", () => ({
  requireJiraApiCredentials: (...args: unknown[]) => requireJiraApiCredentials(...args),
}));

vi.mock("@/lib/integrations/jira/userSearch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/integrations/jira/userSearch")>()),
  fetchJiraUserByAccountId: (...args: unknown[]) => fetchJiraUserByAccountId(...args),
}));

import { assertPlannerAccessMatchesJira } from "./verifyPlannerAccess";

const nextUser = {
  email: "ada@example.com",
  squadId: "south",
  plannerAccess: true,
};

describe("assertPlannerAccessMatchesJira", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findAccounts.mockResolvedValue([{ email: "ada@example.com", accountId: "acct-1" }]);
    findHomes.mockResolvedValue([{ jiraAccountId: "acct-1", resourceName: "Ada Lovelace" }]);
    findBorrows.mockResolvedValue([]);
    findMaps.mockResolvedValue([]);
    requireJiraApiCredentials.mockResolvedValue({ email: "admin@example.com", apiToken: "tok", siteUrl: "https://example.atlassian.net" });
    fetchJiraUserByAccountId.mockResolvedValue({
      accountId: "acct-1",
      displayName: "Ada Lovelace",
      email: "ada@example.com",
    });
  });

  it("skips people whose Sprint Planner access stays off", async () => {
    await assertPlannerAccessMatchesJira(
      [{ email: "ada@example.com", plannerAccess: false }],
      [{ ...nextUser, plannerAccess: false }],
      ["south"],
    );
    expect(findAccounts).not.toHaveBeenCalled();
  });

  it("accepts an email and roster name that match Jira", async () => {
    await expect(
      assertPlannerAccessMatchesJira([{ email: "ada@example.com", plannerAccess: false }], [nextUser], ["south"]),
    ).resolves.toBeUndefined();
  });

  it("rejects an email Jira does not use for that account", async () => {
    fetchJiraUserByAccountId.mockResolvedValue({
      accountId: "acct-1",
      displayName: "Ada Lovelace",
      email: "other@example.com",
    });
    await expect(
      assertPlannerAccessMatchesJira([{ email: "ada@example.com", plannerAccess: false }], [nextUser], ["south"]),
    ).rejects.toThrow(/other@example.com/);
  });

  it("rejects a roster name that is not the Jira name", async () => {
    findHomes.mockResolvedValue([{ jiraAccountId: "acct-1", resourceName: "Ada" }]);
    await expect(
      assertPlannerAccessMatchesJira([{ email: "ada@example.com", plannerAccess: false }], [nextUser], ["south"]),
    ).rejects.toThrow(/Ada Lovelace/);
  });

  it("rejects an email that is not linked to Jira", async () => {
    findAccounts.mockResolvedValue([]);
    await expect(
      assertPlannerAccessMatchesJira([{ email: "ada@example.com", plannerAccess: false }], [nextUser], ["south"]),
    ).rejects.toThrow(/not linked to a Jira account/);
  });
});
