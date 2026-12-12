import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSquadJiraConfig } from "./types";

const readSquadJiraConfig = vi.fn();
const writeSquadJiraConfig = vi.fn();
const applyResourceJiraIdentities = vi.fn();
const pruneAssigneeMapToRoster = vi.fn();
const requireJiraApiCredentials = vi.fn();
const fetchJiraUserByAccountId = vi.fn();
const grantReviewerAccess = vi.fn();
const ensureBorrowedAccessProfile = vi.fn();
const recordMembershipOnAdd = vi.fn(
  async (_squadId: string, _accountId: string, _resourceName: string, _intent: "home" | "borrow") => ({
    typeFromHome: null as string | null,
  }),
);
const syncPersonFromAccount = vi.fn();

vi.mock("@/lib/db/prisma", () => ({
    prisma: {
      resource: {
        findMany: vi.fn(),
        create: vi.fn(),
      },
      personBorrow: {
        deleteMany: vi.fn(),
      },
      personHome: {
        deleteMany: vi.fn(),
      },
    },
}));

const linkPersonKeys = vi.fn(async (_input: Record<string, unknown>) => ({ userId: null as string | null }));

vi.mock("@/lib/planner/personIdentity", () => ({
  linkPersonKeys: (input: Record<string, unknown>) => linkPersonKeys(input),
}));

vi.mock("./configStore", () => ({
  readSquadJiraConfig: (...args: unknown[]) => readSquadJiraConfig(...args),
  writeSquadJiraConfig: (...args: unknown[]) => writeSquadJiraConfig(...args),
}));

vi.mock("./resourceJiraIdentity", () => ({
  applyResourceJiraIdentities: (...args: unknown[]) => applyResourceJiraIdentities(...args),
  pruneAssigneeMapToRoster: (...args: unknown[]) => pruneAssigneeMapToRoster(...args),
}));

vi.mock("@/lib/authz/sessionJiraCredentials", () => ({
  requireJiraApiCredentials: (...args: unknown[]) => requireJiraApiCredentials(...args),
}));

vi.mock("./userSearch", () => ({
  fetchJiraUserByAccountId: (...args: unknown[]) => fetchJiraUserByAccountId(...args),
}));

vi.mock("@/lib/access/grantReviewerAccess", () => ({
  grantReviewerAccess: (
    squadId: string,
    accountId: string,
    title: string | null,
    email?: string | null,
  ) => grantReviewerAccess(squadId, accountId, title, email),
  ensureBorrowedAccessProfile: (
    squadId: string,
    accountId: string,
    name: string,
    email?: string | null,
  ) => ensureBorrowedAccessProfile(squadId, accountId, name, email),
}));

vi.mock("@/lib/planner/personRoster", () => ({
  recordMembershipOnAdd: (
    squadId: string,
    accountId: string,
    resourceName: string,
    intent: "home" | "borrow",
  ) => recordMembershipOnAdd(squadId, accountId, resourceName, intent),
}));

vi.mock("./syncPersonAccount", () => ({
  syncPersonFromAccount: (
    squadId: string,
    name: string,
    accountId: string,
    accessEmail?: string | null,
  ) => syncPersonFromAccount(squadId, name, accountId, accessEmail),
}));

import { prisma } from "@/lib/db/prisma";
import {
  createMappedResource,
  refreshMappedIdentitiesFromJira,
} from "./createMappedResource";

describe("createMappedResource", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const base = defaultSquadJiraConfig();
    readSquadJiraConfig.mockResolvedValue({
      ...base,
      assigneeMap: { Existing: "acct-existing" },
    });
    writeSquadJiraConfig.mockResolvedValue(undefined);
    applyResourceJiraIdentities.mockResolvedValue({
      config: { ...base, assigneeMap: { Existing: "acct-existing", "New Person": "acct-new" } },
      renames: [],
    });
    pruneAssigneeMapToRoster.mockResolvedValue({
      ...base,
      assigneeMap: { Existing: "acct-existing", "New Person": "acct-new" },
    });
    vi.mocked(prisma.resource.findMany).mockResolvedValue([
      { id: "1", name: "Existing" },
    ] as never);
    vi.mocked(prisma.resource.create).mockResolvedValue({ id: "2" } as never);
    syncPersonFromAccount.mockResolvedValue({ jiraSynced: true });
  });

  it("creates resource and maps accountId", async () => {
    const result = await createMappedResource("ventures", {
      type: "BE",
      accountId: "acct-new",
      displayName: "New Person",
      capacityHours: 80,
    });

    expect(prisma.resource.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        squadId: "ventures",
        name: "New Person",
        type: "BE",
        jiraAccountId: "acct-new",
      }),
      select: { id: true },
    });
    expect(linkPersonKeys).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: "acct-new", squadId: "ventures", resourceName: "New Person" }),
    );
    expect(writeSquadJiraConfig).toHaveBeenCalled();
    expect(result.resource.name).toBe("New Person");
    expect(result.config.assigneeMap["New Person"]).toBe("acct-new");
    expect(grantReviewerAccess).toHaveBeenCalledWith("ventures", "acct-new", "Backend", null);
    expect(syncPersonFromAccount).toHaveBeenCalledWith("ventures", "New Person", "acct-new", null);
  });

  it("passes the email from the add dialog into Access and sync", async () => {
    await createMappedResource("ventures", {
      type: "BE",
      accountId: "acct-new",
      displayName: "New Person",
      capacityHours: 80,
      email: "new.person@bosta.co",
    });

    expect(grantReviewerAccess).toHaveBeenCalledWith(
      "ventures",
      "acct-new",
      "Backend",
      "new.person@bosta.co",
    );
    expect(syncPersonFromAccount).toHaveBeenCalledWith(
      "ventures",
      "New Person",
      "acct-new",
      "new.person@bosta.co",
    );
  });

  it("keeps the person when the Jira lookup fails", async () => {
    syncPersonFromAccount.mockRejectedValueOnce(new Error("Jira has no user named \"New Person\"."));

    const result = await createMappedResource("ventures", {
      type: "BE",
      accountId: "acct-new",
      displayName: "New Person",
      capacityHours: 80,
    });

    expect(result.resource.name).toBe("New Person");
    expect(prisma.resource.create).toHaveBeenCalled();
  });

  it("adds an Access profile with no squad when the person is borrowed", async () => {
    await createMappedResource("ventures", {
      type: "BE",
      accountId: "acct-new",
      displayName: "New Person",
      capacityHours: 80,
      intent: "borrow",
    });

    expect(grantReviewerAccess).not.toHaveBeenCalled();
    expect(ensureBorrowedAccessProfile).toHaveBeenCalledWith("ventures", "acct-new", "New Person", null);
    expect(prisma.personBorrow.deleteMany).not.toHaveBeenCalled();
  });

  it("drops the borrow when Access cannot store a Jira email", async () => {
    ensureBorrowedAccessProfile.mockRejectedValueOnce(
      Object.assign(new Error("Jira did not return an email for this person, so they cannot be added to Access."), {
        status: 400,
      }),
    );

    await expect(
      createMappedResource("ventures", {
        type: "BE",
        accountId: "acct-new",
        displayName: "New Person",
        capacityHours: 80,
        intent: "borrow",
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(prisma.personBorrow.deleteMany).toHaveBeenCalledWith({
      where: { homeAccountId: "acct-new", borrowingSquadId: "ventures" },
    });
    expect(prisma.resource.create).not.toHaveBeenCalled();
  });

  it("rejects duplicate accountId", async () => {
    await expect(
      createMappedResource("ventures", {
        type: "FE",
        accountId: "acct-existing",
        displayName: "Someone Else",
        capacityHours: 80,
      }),
    ).rejects.toMatchObject({
      message: expect.stringContaining("already mapped"),
      status: 409,
    });
    expect(prisma.resource.create).not.toHaveBeenCalled();
  });

  it("rejects duplicate displayName case-insensitively", async () => {
    await expect(
      createMappedResource("ventures", {
        type: "FE",
        accountId: "acct-other",
        displayName: "existing",
        capacityHours: 80,
      }),
    ).rejects.toMatchObject({
      message: expect.stringContaining("already exists"),
      status: 409,
    });
    expect(prisma.resource.create).not.toHaveBeenCalled();
  });
});

describe("refreshMappedIdentitiesFromJira", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const base = defaultSquadJiraConfig();
    readSquadJiraConfig.mockResolvedValue({
      ...base,
      assigneeMap: { Short: "acct-1", Stale: "acct-gone" },
    });
    requireJiraApiCredentials.mockResolvedValue({
      email: "a@b.co",
      apiToken: "tok",
      siteUrl: "https://example.atlassian.net",
    });
    vi.mocked(prisma.resource.findMany).mockResolvedValue([{ name: "Short" }] as never);
    fetchJiraUserByAccountId.mockResolvedValue({
      accountId: "acct-1",
      displayName: "Full Name",
    });
    writeSquadJiraConfig.mockResolvedValue(undefined);
    applyResourceJiraIdentities.mockResolvedValue({
      config: base,
      renames: [{ from: "Short", to: "Full Name" }],
    });
    pruneAssigneeMapToRoster.mockResolvedValue({
      ...base,
      assigneeMap: { "Full Name": "acct-1" },
    });
  });

  it("renames via accountId and returns pruned config", async () => {
    const result = await refreshMappedIdentitiesFromJira("ventures");
    expect(fetchJiraUserByAccountId).toHaveBeenCalledWith(expect.anything(), "acct-1");
    expect(applyResourceJiraIdentities).toHaveBeenCalledWith(
      "ventures",
      expect.arrayContaining([
        expect.objectContaining({
          currentName: "Short",
          accountId: "acct-1",
          displayName: "Full Name",
        }),
      ]),
    );
    expect(result.renames).toEqual([{ from: "Short", to: "Full Name" }]);
    expect(result.config.assigneeMap).toEqual({ "Full Name": "acct-1" });
  });
});
