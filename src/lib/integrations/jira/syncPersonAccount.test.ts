import { beforeEach, describe, expect, it, vi } from "vitest";

const requireJiraApiCredentials = vi.fn();
const resolveJiraAccountForPlannerName = vi.fn();
const fetchJiraUserByAccountId = vi.fn();
const applyAssigneeMappings = vi.fn();
const upsertJiraAccount = vi.fn();
const findHomes = vi.fn();
const findHome = vi.fn();
const updateHome = vi.fn();
const createHome = vi.fn();
const deleteHome = vi.fn();
const updateVacations = vi.fn();
const updateBorrows = vi.fn();
const findBorrows = vi.fn();
const findMaps = vi.fn();
const findAccounts = vi.fn();
const deleteAccounts = vi.fn();
const findUser = vi.fn();
const updateUser = vi.fn();
const updateMany = vi.fn();

vi.mock("@/lib/authz/sessionJiraCredentials", () => ({
  requireJiraApiCredentials: (...args: unknown[]) => requireJiraApiCredentials(...args),
}));

vi.mock("./userSearch", () => ({
  resolveJiraAccountForPlannerName: (...args: unknown[]) => resolveJiraAccountForPlannerName(...args),
  fetchJiraUserByAccountId: (...args: unknown[]) => fetchJiraUserByAccountId(...args),
}));

vi.mock("./autoAssigneeMap", () => ({
  applyAssigneeMappings: (...args: unknown[]) => applyAssigneeMappings(...args),
}));

vi.mock("@/lib/authz/jiraAccountsStore", () => ({
  upsertJiraAccount: (...args: unknown[]) => upsertJiraAccount(...args),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    personHome: {
      findMany: (...args: unknown[]) => findHomes(...args),
      findUnique: (...args: unknown[]) => findHome(...args),
      update: (...args: unknown[]) => updateHome(...args),
      create: (...args: unknown[]) => createHome(...args),
      delete: (...args: unknown[]) => deleteHome(...args),
    },
    personVacation: { updateMany: (...args: unknown[]) => updateVacations(...args) },
    personBorrow: {
      updateMany: (...args: unknown[]) => updateBorrows(...args),
      findMany: (...args: unknown[]) => findBorrows(...args),
    },
    jiraAssigneeMap: {
      findMany: (...args: unknown[]) => findMaps(...args),
    },
    jiraAccount: {
      findMany: (...args: unknown[]) => findAccounts(...args),
      deleteMany: (...args: unknown[]) => deleteAccounts(...args),
    },
    user: {
      findUnique: (...args: unknown[]) => findUser(...args),
      update: (...args: unknown[]) => updateUser(...args),
      updateMany: (...args: unknown[]) => updateMany(...args),
    },
    $transaction: async (run: (tx: unknown) => Promise<void>) => {
      const { prisma } = await import("@/lib/db/prisma");
      return run(prisma);
    },
  },
}));

import { isMissingJiraEmailSync, MISSING_JIRA_EMAIL } from "./missingJiraEmail";
import { syncPersonAccountByName } from "./syncPersonAccount";

const config = { assigneeMap: { "Noha Helmy": "acct-1" } };

describe("syncPersonAccountByName", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireJiraApiCredentials.mockResolvedValue({ email: "admin@bosta.co", apiToken: "tok", siteUrl: "https://example.atlassian.net" });
    resolveJiraAccountForPlannerName.mockResolvedValue({
      accountId: "acct-1",
      candidates: [{ accountId: "acct-1", displayName: "Noha Helmy" }],
    });
    fetchJiraUserByAccountId.mockResolvedValue({
      accountId: "acct-1",
      displayName: "Noha Helmy",
      email: "noha.helmy@bosta.co",
    });
    applyAssigneeMappings.mockResolvedValue({ config, renames: [] });
    findHomes.mockResolvedValue([{ jiraAccountId: "acct-1", resourceName: "Noha Helmy" }]);
    findAccounts.mockResolvedValue([]);
    findUser.mockResolvedValue(null);
    updateMany.mockResolvedValue({ count: 1 });
    findBorrows.mockResolvedValue([]);
    findMaps.mockResolvedValue([]);
  });

  it("links the Jira email and the roster account for one matching name", async () => {
    await expect(syncPersonAccountByName("ventures", "Noha Helmy")).resolves.toMatchObject({
      accountId: "acct-1",
      displayName: "Noha Helmy",
      email: "noha.helmy@bosta.co",
      accessLinked: true,
      jiraSynced: true,
      renames: [],
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { email: { in: ["noha.helmy@bosta.co"] } },
      data: expect.objectContaining({ jiraSyncedAt: expect.any(Date), jiraSyncError: null }),
    });
    expect(applyAssigneeMappings).toHaveBeenCalledWith("ventures", [
      { plannerName: "Noha Helmy", accountId: "acct-1", displayName: "Noha Helmy" },
    ]);
    expect(upsertJiraAccount).toHaveBeenCalledWith("noha.helmy@bosta.co", "acct-1");
  });

  it("moves a home row onto the Jira account and keeps its days off", async () => {
    findHomes.mockResolvedValue([{ jiraAccountId: "old-acct", resourceName: "Noha Helmy" }]);
    findHome.mockResolvedValue({
      jiraAccountId: "old-acct",
      squadId: "ventures",
      resourceName: "Noha Helmy",
      vacations: [{ id: "vac-1" }],
      borrows: [],
    });

    await syncPersonAccountByName("ventures", "Noha Helmy");

    expect(createHome).toHaveBeenCalledWith({
      data: { jiraAccountId: "acct-1", squadId: "ventures", resourceName: "Noha Helmy" },
    });
    expect(updateVacations).toHaveBeenCalledWith({
      where: { jiraAccountId: "old-acct" },
      data: { jiraAccountId: "acct-1" },
    });
    expect(deleteHome).toHaveBeenCalledWith({ where: { jiraAccountId: "old-acct" } });
  });

  it("replaces a pending Access email with the Jira email", async () => {
    findAccounts.mockResolvedValue([{ email: "noha.oldacct@sprint-planner.local" }]);
    findUser.mockImplementation(async ({ where }: { where: { email: string } }) =>
      where.email.endsWith("@sprint-planner.local") ? { email: where.email } : null,
    );

    await expect(
      syncPersonAccountByName("ventures", "Noha Helmy", "noha.oldacct@sprint-planner.local"),
    ).resolves.toMatchObject({ accessLinked: true, email: "noha.helmy@bosta.co" });

    expect(updateUser).toHaveBeenCalledWith({
      where: { email: "noha.oldacct@sprint-planner.local" },
      data: { email: "noha.helmy@bosta.co" },
    });
    expect(deleteAccounts).toHaveBeenCalledWith({ where: { email: "noha.oldacct@sprint-planner.local" } });
  });

  it("does not attach a different Access email to the Jira account", async () => {
    const result = await syncPersonAccountByName("ventures", "Noha Helmy", "other@bosta.co");

    expect(result.accessLinked).toBe(false);
    expect(upsertJiraAccount).toHaveBeenCalledTimes(1);
    expect(upsertJiraAccount).toHaveBeenCalledWith("noha.helmy@bosta.co", "acct-1");
  });

  it("refuses several Jira users with the same name", async () => {
    resolveJiraAccountForPlannerName.mockResolvedValue({
      accountId: null,
      candidates: [
        { accountId: "acct-1", displayName: "Noha Helmy" },
        { accountId: "acct-2", displayName: "Noha H" },
      ],
    });

    await expect(syncPersonAccountByName("ventures", "Noha")).rejects.toMatchObject({
      message: expect.stringContaining("Several Jira users"),
      status: 409,
    });
    expect(applyAssigneeMappings).not.toHaveBeenCalled();
  });

  it("refuses a name Jira does not have", async () => {
    resolveJiraAccountForPlannerName.mockResolvedValue({ accountId: null, candidates: [] });

    await expect(syncPersonAccountByName("ventures", "Missing Person")).rejects.toMatchObject({
      status: 404,
    });
  });

  it("stores a failed lookup from People on the roster email", async () => {
    resolveJiraAccountForPlannerName.mockResolvedValue({ accountId: null, candidates: [] });
    findAccounts.mockResolvedValue([{ email: "noha.helmy@bosta.co" }]);

    await expect(syncPersonAccountByName("ventures", "Noha Helmy")).rejects.toMatchObject({ status: 404 });

    expect(updateMany).toHaveBeenCalledWith({
      where: { email: { in: ["noha.helmy@bosta.co"] } },
      data: expect.objectContaining({ jiraSyncedAt: null, jiraSyncError: expect.stringContaining("no user") }),
    });
  });

  it("stores a failed lookup and can succeed on the next click", async () => {
    resolveJiraAccountForPlannerName.mockResolvedValueOnce({ accountId: null, candidates: [] });

    await expect(syncPersonAccountByName("ventures", "Noha Helmy", "noha.helmy@bosta.co")).rejects.toMatchObject({
      status: 404,
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { email: { in: ["noha.helmy@bosta.co"] } },
      data: expect.objectContaining({ jiraSyncedAt: null, jiraSyncError: expect.stringContaining("no user") }),
    });

    updateMany.mockClear();
    resolveJiraAccountForPlannerName.mockResolvedValue({
      accountId: "acct-1",
      candidates: [{ accountId: "acct-1", displayName: "Noha Helmy" }],
    });
    await expect(syncPersonAccountByName("ventures", "Noha Helmy", "noha.helmy@bosta.co")).resolves.toMatchObject({
      jiraSynced: true,
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { email: { in: ["noha.helmy@bosta.co"] } },
      data: expect.objectContaining({ jiraSyncedAt: expect.any(Date), jiraSyncError: null }),
    });
  });

  it("marks synced from the Access email you provided when Jira hides the email", async () => {
    fetchJiraUserByAccountId.mockResolvedValue({
      accountId: "acct-1",
      displayName: "Noha Helmy",
      email: null,
    });

    await expect(syncPersonAccountByName("ventures", "Noha Helmy", "noha.helmy@bosta.co")).resolves.toMatchObject({
      jiraSynced: true,
      email: "noha.helmy@bosta.co",
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { email: { in: ["noha.helmy@bosta.co"] } },
      data: expect.objectContaining({ jiraSyncedAt: expect.any(Date), jiraSyncError: null }),
    });
  });

  it("marks synced from the email already stored for the Jira account", async () => {
    fetchJiraUserByAccountId.mockResolvedValue({
      accountId: "acct-1",
      displayName: "Abdelrahman Abbas",
      email: null,
    });
    findAccounts.mockResolvedValue([{ email: "abdelrahman@bosta.co" }]);

    await expect(syncPersonAccountByName("ventures", "Abdelrahman Abbas")).resolves.toMatchObject({
      jiraSynced: true,
      email: "abdelrahman@bosta.co",
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { email: { in: ["abdelrahman@bosta.co"] } },
      data: expect.objectContaining({ jiraSyncedAt: expect.any(Date), jiraSyncError: null }),
    });
  });

  it("stays Needs sync when Jira hides the email and none is stored", async () => {
    fetchJiraUserByAccountId.mockResolvedValue({
      accountId: "acct-1",
      displayName: "Abdelrahman Abbas",
      email: null,
    });
    findAccounts.mockResolvedValue([]);

    await expect(syncPersonAccountByName("ventures", "Abdelrahman Abbas")).resolves.toMatchObject({
      jiraSynced: false,
      error: expect.stringContaining("email"),
    });
  });
});

describe("isMissingJiraEmailSync", () => {
  it("is true for soft miss with the missing-email message", () => {
    expect(
      isMissingJiraEmailSync({ jiraSynced: false, error: MISSING_JIRA_EMAIL }),
    ).toBe(true);
    expect(
      isMissingJiraEmailSync({
        jiraSynced: false,
        error: "Jira did not return an email for Abdelrahman Abbas.",
      }),
    ).toBe(true);
  });

  it("is false for successful sync or unrelated failures", () => {
    expect(isMissingJiraEmailSync({ jiraSynced: true, error: null })).toBe(false);
    expect(isMissingJiraEmailSync({ jiraSynced: false, error: "No Jira user matched." })).toBe(
      false,
    );
    expect(isMissingJiraEmailSync({ jiraSynced: false, error: null })).toBe(false);
    expect(isMissingJiraEmailSync({ error: MISSING_JIRA_EMAIL })).toBe(false);
  });
});
