import { beforeEach, describe, expect, it, vi } from "vitest";

const findHome = vi.fn();
const updateHomes = vi.fn();
const updateBorrows = vi.fn();
const updateMaps = vi.fn();
const findMaps = vi.fn();
const requireJiraApiCredentials = vi.fn();
const fetchJiraUserByAccountId = vi.fn();
const resolveJiraAccountForPlannerName = vi.fn();
const applyResourceJiraIdentities = vi.fn();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    personHome: {
      findUnique: (...args: unknown[]) => findHome(...args),
      updateMany: (...args: unknown[]) => updateHomes(...args),
    },
    personBorrow: { updateMany: (...args: unknown[]) => updateBorrows(...args) },
    jiraAssigneeMap: {
      updateMany: (...args: unknown[]) => updateMaps(...args),
      findMany: (...args: unknown[]) => findMaps(...args),
    },
  },
}));

vi.mock("@/lib/authz/sessionJiraCredentials", () => ({
  requireJiraApiCredentials: (...args: unknown[]) => requireJiraApiCredentials(...args),
}));

vi.mock("@/lib/integrations/jira/userSearch", () => ({
  fetchJiraUserByAccountId: (...args: unknown[]) => fetchJiraUserByAccountId(...args),
  resolveJiraAccountForPlannerName: (...args: unknown[]) => resolveJiraAccountForPlannerName(...args),
}));

vi.mock("@/lib/integrations/jira/resourceJiraIdentity", () => ({
  applyResourceJiraIdentities: (...args: unknown[]) => applyResourceJiraIdentities(...args),
}));

import { syncRosterNameToJira } from "./syncAccessJiraName";

describe("syncRosterNameToJira", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireJiraApiCredentials.mockResolvedValue({
      email: "admin@bosta.co",
      apiToken: "tok",
      siteUrl: "https://bostateam.atlassian.net",
    });
    findMaps.mockResolvedValue([{ squadId: "ventures", resourceName: "Amira" }]);
    applyResourceJiraIdentities.mockResolvedValue({
      renames: [{ from: "Amira", to: "Amira Mosa" }],
    });
  });

  it("renames the roster to the Jira display name", async () => {
    fetchJiraUserByAccountId.mockResolvedValue({
      accountId: "acct-1",
      displayName: "Amira Mosa",
      email: "amira.mosa@bosta.co",
    });

    await expect(syncRosterNameToJira("acct-1", "Amira", "ventures")).resolves.toEqual({
      accountId: "acct-1",
      displayName: "Amira Mosa",
      renames: [{ squadId: "ventures", from: "Amira", to: "Amira Mosa" }],
    });
    expect(resolveJiraAccountForPlannerName).not.toHaveBeenCalled();
    expect(applyResourceJiraIdentities).toHaveBeenCalledWith("ventures", [
      { currentName: "Amira", accountId: "acct-1", displayName: "Amira Mosa" },
    ]);
  });

  it("searches Jira by name when the stored account is missing", async () => {
    fetchJiraUserByAccountId.mockResolvedValueOnce(null).mockResolvedValueOnce({
      accountId: "acct-2",
      displayName: "Amira Mosa",
      email: "amira.mosa@bosta.co",
    });
    resolveJiraAccountForPlannerName.mockResolvedValue({
      accountId: "acct-2",
      candidates: [{ accountId: "acct-2", displayName: "Amira Mosa" }],
    });
    findHome.mockResolvedValue(null);
    findMaps.mockResolvedValue([]);

    await expect(syncRosterNameToJira("acct-1", "Amira", "ventures")).resolves.toMatchObject({
      accountId: "acct-2",
      displayName: "Amira Mosa",
    });
    expect(updateMaps).toHaveBeenCalled();
  });
});
