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
    requireJiraApiCredentials.mockResolvedValue({ email: "admin@example.com", apiToken: "tok", siteUrl: "https://example.atlassian.net" });
    fetchJiraUserByAccountId.mockResolvedValue({ accountId: "acct-1", displayName: "Ada", email: "ada@example.com" });
    findUser.mockResolvedValue(null);
    createUser.mockResolvedValue({ email: "ada@example.com" });
    updateUser.mockResolvedValue({ email: "ada@example.com" });
  });

  it("creates a reviewer on the squad when Access has no user yet", async () => {
    await grantReviewerAccess("ship", "acct-1", "Backend");

    expect(createUser).toHaveBeenCalledWith({
      data: {
        email: "ada@example.com",
        role: "reviewer",
        squadId: "ship",
        title: "Backend",
        plannerAccess: false,
      },
    });
    expect(updateUser).not.toHaveBeenCalled();
    expect(invalidateAccessRegistryCache).toHaveBeenCalled();
  });

  it("leaves an existing Access role unchanged", async () => {
    findUser.mockResolvedValue({ title: "FE" });

    await grantReviewerAccess("ship", "acct-1", "Backend");

    expect(createUser).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("fills a missing title without changing the role", async () => {
    findJiraAccount.mockResolvedValue({ email: "ada@example.com" });
    findUser.mockResolvedValue({ title: null });

    await grantReviewerAccess("ship", "acct-1", "Quality Control");

    expect(createUser).not.toHaveBeenCalled();
    expect(updateUser).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      data: { title: "Quality Control" },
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

  it("creates an Access profile with an empty squad, empty title, and the Jira email", async () => {
    await ensureBorrowedAccessProfile("ventures", "acct-1", "Ada Lovelace");

    expect(createUser).toHaveBeenCalledWith({
      data: {
        email: "ada@example.com",
        role: "reviewer",
        squadId: null,
        title: null,
        plannerAccess: false,
      },
    });
    expect(upsertJiraAccount).toHaveBeenCalledWith("ada@example.com", "acct-1");
  });

  it("leaves an existing Access squad and title unchanged", async () => {
    findUser.mockResolvedValue({ role: "reviewer" });

    await ensureBorrowedAccessProfile("ventures", "acct-1", "Ada Lovelace");

    expect(createUser).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("replaces a stand-in email with the Jira email without setting a squad", async () => {
    findJiraAccount.mockResolvedValue({ email: "ada.acct1@sprint-planner.local" });
    findUser.mockResolvedValueOnce(null).mockResolvedValueOnce({ role: "reviewer" });

    await ensureBorrowedAccessProfile("ventures", "acct-1", "Ada Lovelace");

    expect(updateUser).toHaveBeenCalledWith({
      where: { email: "ada.acct1@sprint-planner.local" },
      data: { email: "ada@example.com" },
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

  it("creates an Access profile with Sprint Planner access off", async () => {
    await expect(placeAccessProfile("ship", "acct-1", "Ada Lovelace", "Backend")).resolves.toEqual({
      created: true,
      plannerAccess: false,
    });
    expect(createUser).toHaveBeenCalledWith({
      data: {
        email: "ada@example.com",
        role: "reviewer",
        squadId: "ship",
        title: "Backend",
        plannerAccess: false,
      },
    });
  });

  it("keeps a super admin in that role and stores the squad they sit on", async () => {
    findUser.mockResolvedValue({ role: "super_admin", title: "Engineering Manager", plannerAccess: true });

    await expect(placeAccessProfile("ventures", "acct-1", "Noha Helmy", null)).resolves.toEqual({
      created: false,
      plannerAccess: true,
    });
    expect(updateUser).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      data: { squadId: "ventures" },
    });
  });

  it("moves an existing profile without turning Sprint Planner access on", async () => {
    findUser.mockResolvedValue({ role: "reviewer", title: "Backend", plannerAccess: false });

    await expect(placeAccessProfile("ventures", "acct-1", "Ada Lovelace", "Backend")).resolves.toEqual({
      created: false,
      plannerAccess: false,
    });
    expect(createUser).not.toHaveBeenCalled();
    expect(updateUser).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      data: { squadId: "ventures" },
    });
  });
});
