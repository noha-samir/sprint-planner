import { beforeEach, describe, expect, it, vi } from "vitest";

const findJiraAccount = vi.fn();
const deleteJiraAccount = vi.fn();
const findUser = vi.fn();
const updateUser = vi.fn();
const createUser = vi.fn();
const requireJiraApiCredentials = vi.fn();
const fetchJiraUserByAccountId = vi.fn();
const upsertJiraAccount = vi.fn();
const invalidateAccessRegistryCache = vi.fn();

const findPersonHome = vi.fn();
const updateManyUsers = vi.fn();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    jiraAccount: {
      findFirst: (...args: unknown[]) => findJiraAccount(...args),
      deleteMany: (...args: unknown[]) => deleteJiraAccount(...args),
    },
    user: {
      findUnique: (...args: unknown[]) => findUser(...args),
      update: (...args: unknown[]) => updateUser(...args),
      create: (...args: unknown[]) => createUser(...args),
      updateMany: (...args: unknown[]) => updateManyUsers(...args),
    },
    personHome: {
      findUnique: (...args: unknown[]) => findPersonHome(...args),
    },
  },
}));

vi.mock("@/lib/authz/sessionJiraCredentials", () => ({
  requireJiraApiCredentials: (...args: unknown[]) => requireJiraApiCredentials(...args),
}));

vi.mock("@/lib/integrations/jira/userSearch", () => ({
  fetchJiraUserByAccountId: (...args: unknown[]) => fetchJiraUserByAccountId(...args),
}));

vi.mock("@/lib/authz/jiraAccountsStore", () => ({
  upsertJiraAccount: (...args: unknown[]) => upsertJiraAccount(...args),
}));

vi.mock("./registry", () => ({
  invalidateAccessRegistryCache: () => invalidateAccessRegistryCache(),
}));

import { assignAccessTitle, ensureBorrowedAccessProfile, grantReviewerAccess, placeAccessProfile } from "./grantReviewerAccess";

describe("grantReviewerAccess", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findJiraAccount.mockResolvedValue(null);
    findPersonHome.mockResolvedValue({ squadId: "ship" });
    requireJiraApiCredentials.mockResolvedValue({ email: "admin@example.com", apiToken: "tok", siteUrl: "https://example.atlassian.net" });
    fetchJiraUserByAccountId.mockResolvedValue({ accountId: "acct-1", displayName: "Ada", email: "ada@example.com" });
    findUser.mockResolvedValue(null);
    createUser.mockResolvedValue({ email: "ada@example.com" });
    updateUser.mockResolvedValue({ email: "ada@example.com" });
    updateManyUsers.mockResolvedValue({ count: 1 });
  });

  it("creates a reviewer on the PersonHome squad when Access has no user yet", async () => {
    await grantReviewerAccess("ship", "acct-1", "Backend");

    expect(createUser).toHaveBeenCalledWith({
      data: {
        email: "ada@example.com",
        role: "reviewer",
        squadId: "ship",
        noHome: false,
        title: "Backend",
        plannerAccess: false,
        jiraAccountId: "acct-1",
      },
    });
    expect(updateUser).not.toHaveBeenCalled();
    expect(invalidateAccessRegistryCache).toHaveBeenCalled();
  });

  it("mirrors PersonHome onto an existing Access user", async () => {
    findUser.mockResolvedValue({ title: "FE" });
    findPersonHome.mockResolvedValue({ squadId: "ventures" });

    await grantReviewerAccess("ship", "acct-1", "Backend");

    expect(createUser).not.toHaveBeenCalled();
    expect(updateUser).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      data: { squadId: "ventures", noHome: false, jiraAccountId: "acct-1" },
    });
  });

  it("fills a missing title and mirrors PersonHome", async () => {
    findJiraAccount.mockResolvedValue({ email: "ada@example.com" });
    findUser.mockResolvedValue({ title: null });

    await grantReviewerAccess("ship", "acct-1", "Quality Control");

    expect(createUser).not.toHaveBeenCalled();
    expect(updateUser).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      data: { squadId: "ship", noHome: false, title: "Quality Control", jiraAccountId: "acct-1" },
    });
  });

  it("refuses to add a person when Jira has no email", async () => {
    fetchJiraUserByAccountId.mockResolvedValue({ accountId: "acct-1", displayName: "Ada", email: null });

    await expect(grantReviewerAccess("ship", "acct-1", "Backend")).rejects.toMatchObject({
      message: expect.stringContaining("email"),
      status: 400,
    });
    expect(createUser).not.toHaveBeenCalled();
  });

  it("uses the email from the add dialog when Jira hides it", async () => {
    fetchJiraUserByAccountId.mockResolvedValue({ accountId: "acct-1", displayName: "Ada", email: null });

    await grantReviewerAccess("ship", "acct-1", "Backend", "ada@bosta.co");

    expect(upsertJiraAccount).toHaveBeenCalledWith("ada@bosta.co", "acct-1");
    expect(createUser).toHaveBeenCalledWith({
      data: expect.objectContaining({
        email: "ada@bosta.co",
        title: "Backend",
        plannerAccess: false,
      }),
    });
  });
});

describe("assignAccessTitle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findJiraAccount.mockResolvedValue(null);
    requireJiraApiCredentials.mockResolvedValue({ email: "admin@example.com", apiToken: "tok", siteUrl: "https://example.atlassian.net" });
    fetchJiraUserByAccountId.mockResolvedValue({ accountId: "acct-1", displayName: "Ada Lovelace", email: null });
    findUser.mockResolvedValue(null);
    createUser.mockResolvedValue({ email: "pending" });
    updateUser.mockResolvedValue({ email: "pending" });
  });

  it("adds an Access row with Sprint Planner access off even when Jira hides the email", async () => {
    await assignAccessTitle("ship", "acct-1", "Backend", "Ada Lovelace");

    expect(createUser).toHaveBeenCalledWith({
      data: expect.objectContaining({
        role: "reviewer",
        squadId: null,
        title: "Backend",
        plannerAccess: false,
        email: expect.stringMatching(/@sprint-planner\.local$/),
      }),
    });
  });

  it("uses the Jira email when Jira returns one", async () => {
    fetchJiraUserByAccountId.mockResolvedValue({
      accountId: "acct-1",
      displayName: "Ada Lovelace",
      email: "ada@example.com",
    });

    await assignAccessTitle("ship", "acct-1", "Frontend", "Ada Lovelace");

    expect(createUser).toHaveBeenCalledWith({
      data: expect.objectContaining({
        email: "ada@example.com",
        title: "Frontend",
        plannerAccess: false,
      }),
    });
  });
});

describe("ensureBorrowedAccessProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findJiraAccount.mockResolvedValue(null);
    findPersonHome.mockResolvedValue(null);
    requireJiraApiCredentials.mockResolvedValue({
      email: "admin@example.com",
      apiToken: "tok",
      siteUrl: "https://example.atlassian.net",
    });
    fetchJiraUserByAccountId.mockResolvedValue({
      accountId: "acct-1",
      displayName: "Ada Lovelace",
      email: "ada@example.com",
    });
    findUser.mockResolvedValue(null);
    createUser.mockResolvedValue({ email: "ada@example.com" });
    updateUser.mockResolvedValue({ email: "ada@example.com" });
    updateManyUsers.mockResolvedValue({ count: 1 });
  });

  it("creates an Access profile with an empty squad, empty title, and the Jira email", async () => {
    await ensureBorrowedAccessProfile("ventures", "acct-1", "Ada Lovelace");

    expect(createUser).toHaveBeenCalledWith({
      data: {
        email: "ada@example.com",
        role: "reviewer",
        squadId: null,
        noHome: false,
        title: null,
        plannerAccess: false,
        jiraAccountId: "acct-1",
      },
    });
    expect(upsertJiraAccount).toHaveBeenCalledWith("ada@example.com", "acct-1");
  });

  it("mirrors PersonHome onto an existing Access user", async () => {
    findUser.mockResolvedValue({ role: "reviewer" });
    findPersonHome.mockResolvedValue({ squadId: "ship" });

    await ensureBorrowedAccessProfile("ventures", "acct-1", "Ada Lovelace");

    expect(createUser).not.toHaveBeenCalled();
    expect(updateManyUsers).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      data: { squadId: "ship", noHome: false, jiraAccountId: "acct-1" },
    });
  });

  it("replaces a stand-in email with the Jira email without setting a squad", async () => {
    findJiraAccount.mockResolvedValue({ email: "ada.acct1@sprint-planner.local" });
    findUser.mockResolvedValueOnce(null).mockResolvedValueOnce({ role: "reviewer" });

    await ensureBorrowedAccessProfile("ventures", "acct-1", "Ada Lovelace");

    expect(updateUser).toHaveBeenCalledWith({
      where: { email: "ada.acct1@sprint-planner.local" },
      data: { email: "ada@example.com", squadId: null, noHome: false, jiraAccountId: "acct-1" },
    });
    expect(createUser).not.toHaveBeenCalled();
  });

  it("refuses to add a profile when Jira has no email", async () => {
    fetchJiraUserByAccountId.mockResolvedValue({ accountId: "acct-1", displayName: "Ada", email: null });

    await expect(ensureBorrowedAccessProfile("ventures", "acct-1", "Ada Lovelace")).rejects.toMatchObject({
      message: expect.stringContaining("email"),
      status: 400,
    });
    expect(createUser).not.toHaveBeenCalled();
    expect(upsertJiraAccount).not.toHaveBeenCalled();
  });

  it("stores the email from the borrow dialog when Jira hides it", async () => {
    fetchJiraUserByAccountId.mockResolvedValue({ accountId: "acct-1", displayName: "Ada", email: null });

    await ensureBorrowedAccessProfile("ventures", "acct-1", "Ada Lovelace", "ada@bosta.co");

    expect(upsertJiraAccount).toHaveBeenCalledWith("ada@bosta.co", "acct-1");
    expect(createUser).toHaveBeenCalledWith({
      data: expect.objectContaining({
        email: "ada@bosta.co",
        squadId: null,
        noHome: false,
        title: null,
        plannerAccess: false,
      }),
    });
  });
});

describe("placeAccessProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findJiraAccount.mockResolvedValue(null);
    findPersonHome.mockResolvedValue({ squadId: "ship" });
    requireJiraApiCredentials.mockResolvedValue({
      email: "admin@example.com",
      apiToken: "tok",
      siteUrl: "https://example.atlassian.net",
    });
    fetchJiraUserByAccountId.mockResolvedValue({
      accountId: "acct-1",
      displayName: "Ada Lovelace",
      email: "ada@example.com",
    });
    findUser.mockResolvedValue(null);
    createUser.mockResolvedValue({ email: "ada@example.com" });
    updateUser.mockResolvedValue({ email: "ada@example.com" });
  });

  it("creates an Access profile mirrored from PersonHome", async () => {
    await expect(placeAccessProfile("ship", "acct-1", "Ada Lovelace", "Backend")).resolves.toEqual({
      created: true,
      plannerAccess: false,
    });
    expect(createUser).toHaveBeenCalledWith({
      data: {
        email: "ada@example.com",
        role: "reviewer",
        squadId: "ship",
        noHome: false,
        title: "Backend",
        plannerAccess: false,
        jiraAccountId: "acct-1",
      },
    });
  });

  it("keeps a super admin role and mirrors PersonHome, not the viewing squad", async () => {
    findUser.mockResolvedValue({ role: "super_admin", title: "Engineering Manager", plannerAccess: true });
    findPersonHome.mockResolvedValue({ squadId: "edge" });

    await expect(placeAccessProfile("ventures", "acct-1", "Noha Helmy", null)).resolves.toEqual({
      created: false,
      plannerAccess: true,
    });
    expect(updateUser).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      data: { squadId: "edge", noHome: false, jiraAccountId: "acct-1" },
    });
  });

  it("does not invent a sit squad different from PersonHome", async () => {
    findUser.mockResolvedValue({ role: "reviewer", title: "Backend", plannerAccess: false });
    findPersonHome.mockResolvedValue({ squadId: "ship" });

    await expect(placeAccessProfile("ventures", "acct-1", "Ada Lovelace", "Backend")).resolves.toEqual({
      created: false,
      plannerAccess: false,
    });
    expect(createUser).not.toHaveBeenCalled();
    expect(updateUser).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      data: { squadId: "ship", noHome: false, jiraAccountId: "acct-1" },
    });
  });
});
